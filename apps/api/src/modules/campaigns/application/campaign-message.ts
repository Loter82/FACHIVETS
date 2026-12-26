import { escapeHtml, TELEGRAM_MAX_LEN } from '../../telegram/application/sale-message';
import type { CampaignItem } from './campaign-validation';

/** Ліміт Telegram на підпис під фото. */
export const CAPTION_MAX = 1024;
const ELLIPSIS = '…';

export interface CampaignContent {
  title: string;
  body: string;
  items: CampaignItem[];
  linkUrl: string | null;
  linkLabel: string;
}

export interface CampaignMessage {
  parts: string[];
  replyMarkup?: { inline_keyboard: Array<Array<{ text: string; url: string }>> };
}

const MONEY = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Екранує префікс тексту так, щоб результат не перевищував max (обрізання ДО екранування). */
function fitEscaped(raw: string, max: number): { text: string; cut: boolean } {
  const chars = Array.from(raw);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const next = out + escapeHtml(chars[i]!);
    if (next.length > max) return { text: out, cut: true };
    out = next;
  }
  return { text: out, cut: false };
}

/** Ділить довгий сирий рядок на екрановані шматки ≤ max. */
function escapedChunks(raw: string, max: number): string[] {
  const chunks: string[] = [];
  let rest = raw;
  while (rest.length > 0) {
    const { text } = fitEscaped(rest, max);
    if (text === '') break; // max замалий для одного символа: нічого не робимо
    chunks.push(text);
    rest = Array.from(rest).slice(Array.from(unescape(text)).length).join('');
  }
  return chunks;
}

/** Зворотне екранування (лише наші три сутності) для підрахунку кількості взятих символів. */
function unescape(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function priceLine(it: CampaignItem): string {
  const name = escapeHtml(it.name);
  if (it.oldPrice !== undefined && it.newPrice !== undefined) {
    return `• ${name} — було ${MONEY.format(it.oldPrice)} → зараз ${MONEY.format(it.newPrice)} грн`;
  }
  const single = it.newPrice ?? it.oldPrice;
  return single !== undefined ? `• ${name} — ${MONEY.format(single)} грн` : `• ${name}`;
}

function buildMarkup(c: CampaignContent): CampaignMessage['replyMarkup'] {
  if (!c.linkUrl) return undefined;
  const label = c.linkLabel.trim() || 'Детальніше';
  return { inline_keyboard: [[{ text: label, url: c.linkUrl }]] };
}

/** Підпис під фото: один шматок ≤ 1024, обрізаний по межі рядка/символа, теги не рвуться. */
function buildCaption(c: CampaignContent): string {
  const titleBudget = Math.floor(CAPTION_MAX / 2) - '<b></b>'.length;
  const title = fitEscaped(c.title.trim(), titleBudget);
  let out = `<b>${title.text}${title.cut ? ELLIPSIS : ''}</b>`;
  let cut = false;

  const lines = c.items.map(priceLine);
  let wrote = false;
  for (const line of lines) {
    const addition = `${wrote ? '\n' : '\n\n'}${line}`;
    if (out.length + addition.length + ELLIPSIS.length > CAPTION_MAX) {
      cut = true;
      break;
    }
    out += addition;
    wrote = true;
  }

  const body = c.body.trim();
  if (body && !cut) {
    const sep = '\n\n';
    const room = CAPTION_MAX - out.length - sep.length;
    const fit = fitEscaped(body, Math.max(0, room - ELLIPSIS.length));
    if (fit.cut) {
      if (fit.text) out += `${sep}${fit.text}`;
      cut = true;
    } else if (out.length + sep.length + fit.text.length <= CAPTION_MAX) {
      out += `${sep}${fit.text}`;
    } else {
      cut = true;
    }
  } else if (body) {
    cut = true;
  }
  if (cut || title.cut) out += ELLIPSIS;
  return out.length > CAPTION_MAX ? out.slice(0, CAPTION_MAX) : out;
}

/** Текст без фото: ділиться на частини ≤ 4096 по рядках; довгий рядок дробиться за символами. */
function buildTextParts(c: CampaignContent): string[] {
  const lines: string[] = [];
  const title = escapedChunks(c.title.trim(), TELEGRAM_MAX_LEN - '<b></b>'.length);
  lines.push(`<b>${title[0] ?? ''}</b>`);
  if (c.items.length > 0) {
    lines.push('');
    for (const it of c.items) lines.push(priceLine(it));
  }
  const body = c.body.trim();
  if (body) {
    lines.push('');
    for (const raw of body.split('\n')) {
      if (raw.length === 0) lines.push('');
      else lines.push(...escapedChunks(raw, TELEGRAM_MAX_LEN));
    }
  }

  const parts: string[] = [];
  let current = '';
  for (const line of lines) {
    const candidate = current === '' && parts.length === 0 && line === '' ? '' : current === '' ? line : `${current}\n${line}`;
    if (candidate.length > TELEGRAM_MAX_LEN) {
      parts.push(current.trimEnd());
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current.trim() !== '' || parts.length === 0) parts.push(current.trimEnd());
  return parts.filter((p) => p !== '');
}

/**
 * Повідомлення рекламного поста. З фото це один підпис (≤ 1024); без фото — текст ≤ 4096
 * у кількох частинах. Кнопка-посилання повертається окремо: відправник вішає її на фото
 * або на останню частину.
 */
export function buildCampaignMessage(c: CampaignContent, hasPhoto: boolean): CampaignMessage {
  const replyMarkup = buildMarkup(c);
  const parts = hasPhoto ? [buildCaption(c)] : buildTextParts(c);
  return replyMarkup ? { parts, replyMarkup } : { parts };
}
