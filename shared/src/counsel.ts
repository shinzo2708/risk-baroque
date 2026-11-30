// Consejo real con voz: lo que dice cada consejero este año.

export type CounselRole = 'chancellor' | 'marshal' | 'treasurer' | 'bishop';
export const COUNSEL_ROLES: CounselRole[] = ['chancellor', 'marshal', 'treasurer', 'bishop'];

export interface CounselLine {
  role: CounselRole;
  /** Nombre del consejero (con su tratamiento). */
  who: string;
  /** Su cargo. */
  title: string;
  /** El consejo, en primera persona. */
  text: string;
  /** Si apoya, advierte o discrepa de los demás. */
  stance: 'apoya' | 'advierte' | 'discrepa';
}

export interface Counsel {
  year: number;
  source: 'IA' | 'plantillas';
  lines: CounselLine[];
  /** La IA está pensando: de momento son las plantillas. */
  pending?: boolean;
}
