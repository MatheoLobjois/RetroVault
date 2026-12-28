/**
 * VisionService - Reconnaissance visuelle d'une photo de console ou de jeu, 100 % dans le navigateur.
 * Modèle CLIP (Transformers.js) : on compare l'image à des descriptions (« a photo of a Game Boy Color console »…)
 * et on obtient une probabilité par console / par support de jeu. Aucune image n'est envoyée à un serveur.
 * Le modèle (~150 Mo) est téléchargé à la première utilisation, seulement si l'utilisateur l'active, puis gardé en cache.
 */
import { CONSOLE_DB, MEDIA, NOT_A_GAME } from '../data/consoles.js?v=14';

export const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
export const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';
const LOGIT_SCALE = 100; // valeur d'entraînement de CLIP

const defaultLoader = () => import(TRANSFORMERS_URL);

/** Étiquettes comparées à la photo : chaque console, chaque support de jeu, et des « intrus » (pas un jeu). */
export function buildVisionLabels() {
  return [
    ...CONSOLE_DB.map((c) => ({ kind: 'console', id: c.id, prompt: `a photo of a ${c.prompt}` })),
    ...MEDIA.map((m) => ({ kind: 'media', key: m.key, prompt: `a photo of a ${m.label}` })),
    ...NOT_A_GAME.map((o) => ({ kind: 'other', prompt: `a photo of ${o}` }))
  ];
}

const normalize = (v) => { const n = Math.hypot(...v) || 1; return Float32Array.from(v, (x) => x / n); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
function softmax(xs) {
  const m = Math.max(...xs);
  const e = xs.map((x) => Math.exp(x - m));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}
/** Tenseur [n, d] -> n vecteurs normalisés. */
function rows(tensor) {
  const [n, d] = tensor.dims;
  return Array.from({ length: n }, (_, i) => normalize(tensor.data.slice(i * d, (i + 1) * d)));
}

export class VisionService {
  constructor({ loader = defaultLoader, model = CLIP_MODEL, labels = buildVisionLabels() } = {}) {
    this.loader = loader;
    this.model = model;
    this.labels = labels;
    this.engine = null;
    this.loading = null;
    this.textEmbeds = null;
  }

  get ready() { return Boolean(this.engine); }

  /** Télécharge les modèles (une fois) et prépare les étiquettes. onProgress({ phase, loaded, total }). */
  load(onProgress) {
    if (this.engine) return Promise.resolve();
    this.loading ??= this.#load(onProgress).catch((err) => { this.loading = null; throw err; });
    return this.loading;
  }

  async #load(onProgress) {
    const T = await this.loader();
    if (T.env) T.env.allowLocalModels = false;
    const files = new Map();
    const progress_callback = (p) => {
      if (p?.status === 'progress' && p.total) {
        files.set(p.file, { loaded: p.loaded, total: p.total });
        let loaded = 0; let total = 0;
        for (const f of files.values()) { loaded += f.loaded; total += f.total; }
        onProgress?.({ phase: 'download', loaded, total });
      }
    };
    const opts = { dtype: 'q8', progress_callback };
    const [tokenizer, textModel, processor, visionModel] = await Promise.all([
      T.AutoTokenizer.from_pretrained(this.model),
      T.CLIPTextModelWithProjection.from_pretrained(this.model, opts),
      T.AutoProcessor.from_pretrained(this.model),
      T.CLIPVisionModelWithProjection.from_pretrained(this.model, opts)
    ]);
    this.engine = { T, tokenizer, textModel, processor, visionModel };
    onProgress?.({ phase: 'labels' });
    this.textEmbeds = await this.#embedTexts(this.labels.map((l) => l.prompt));
  }

  async #embedTexts(texts) {
    const { tokenizer, textModel } = this.engine;
    const out = [];
    for (let i = 0; i < texts.length; i += 32) {
      const inputs = tokenizer(texts.slice(i, i + 32), { padding: true, truncation: true });
      const { text_embeds: emb } = await textModel(inputs);
      out.push(...rows(emb));
    }
    return out;
  }

  /** Analyse une photo (File/Blob). Renvoie les probabilités par console, par support de jeu, et « pas un jeu ». */
  async analyze(file) {
    if (!this.engine) throw new Error('Modèle non chargé');
    const { T, processor, visionModel } = this.engine;
    const image = await T.RawImage.fromBlob(file);
    const { image_embeds: emb } = await visionModel(await processor(image));
    const embedding = rows(emb)[0];
    const probs = softmax(this.textEmbeds.map((t) => dot(embedding, t) * LOGIT_SCALE));
    const result = { consoles: {}, platforms: {}, other: 0, top: [], embedding };
    this.labels.forEach((l, i) => {
      if (l.kind === 'console') result.consoles[l.id] = probs[i];
      else if (l.kind === 'media') result.platforms[l.key] = probs[i];
      else result.other += probs[i];
    });
    result.top = this.labels.map((l, i) => ({ ...l, prob: probs[i] })).sort((a, b) => b.prob - a.prob).slice(0, 5);
    return result;
  }

  /** Ressemblance (cosinus) entre l'image analysée et des textes libres, ex. les titres candidats. */
  async scoreTexts(embedding, texts) {
    if (!this.engine || !texts.length) return texts.map(() => 0);
    return (await this.#embedTexts(texts)).map((t) => dot(embedding, t));
  }
}
