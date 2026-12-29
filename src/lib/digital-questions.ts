/**
 * Questions posées à l'acheteur au moment de l'achat.
 *
 * Calendly et Gumroad collectent quelques informations utiles avant de livrer
 * (taille, compte Discord, besoin particulier). Trois maximum : chaque champ
 * supplémentaire fait perdre des acheteurs — c'est la règle que rappelle
 * Eventbrite (« ajouter un quatrième champ fait chuter la conversion »).
 *
 * Les réponses vivent dans le contexte du droit d'achat, jamais dans la fiche
 * publique.
 */

export type DigitalQuestion = {
  /** Ce que l'acheteur lit. */
  label: string;
  /** Refuser l'achat tant que la réponse manque. */
  required: boolean;
};

export const DIGITAL_QUESTIONS_MAX = 3;
export const DIGITAL_QUESTION_LABEL_MAX = 80;
export const DIGITAL_ANSWER_MAX = 300;

export function sanitizeDigitalQuestions(input: unknown): DigitalQuestion[] {
  if (!Array.isArray(input)) return [];
  const out: DigitalQuestion[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const record = (item ?? {}) as { label?: unknown; required?: unknown };
    const label = String(record.label ?? '').trim().slice(0, DIGITAL_QUESTION_LABEL_MAX);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, required: record.required === true });
    if (out.length >= DIGITAL_QUESTIONS_MAX) break;
  }
  return out;
}

/** Lecture d'une colonne jsonb : jamais de confiance dans son contenu. */
export function readDigitalQuestions(value: unknown): DigitalQuestion[] {
  return sanitizeDigitalQuestions(value);
}

/**
 * Réponses d'un acheteur : uniquement les questions posées par le vendeur,
 * une réponse par question, longueur bornée. Une réponse obligatoire vide
 * fait échouer la validation.
 */
export function sanitizeDigitalAnswers(
  input: unknown,
  questions: DigitalQuestion[],
): { ok: true; answers: Array<{ label: string; answer: string }> } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input : [];
  const byLabel = new Map<string, string>();
  for (const item of raw) {
    const record = (item ?? {}) as { label?: unknown; answer?: unknown };
    const label = String(record.label ?? '').trim().toLowerCase();
    if (!label) continue;
    const answer = String(record.answer ?? '').trim().slice(0, DIGITAL_ANSWER_MAX);
    byLabel.set(label, answer);
  }

  const answers: Array<{ label: string; answer: string }> = [];
  for (const question of questions) {
    const answer = byLabel.get(question.label.toLowerCase()) || '';
    if (question.required && !answer) {
      return { ok: false, error: `Répondez à « ${question.label} ».` };
    }
    if (answer) answers.push({ label: question.label, answer });
  }
  return { ok: true, answers };
}
