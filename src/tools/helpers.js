// Compact JSON (no indentation) keeps tool results ~30% smaller.
// Shared wrapper for every tool: rate limit, audit log, friendly errors.
import { checkCallRate, LimitError } from '../guard/limits.js';
import { audit } from '../guard/audit.js';
import { NotAllowedError, WorksAppError, SessionExpiredError } from '../worksapp/client.js';

export function text(obj) {
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] };
}

export function guarded(ctx, toolName, kind, handler) {
  return async (args) => {
    const started = Date.now();
    const base = { user: ctx.userKey, tool: toolName, kind, args: redact(args) };
    try {
      checkCallRate(ctx.userKey);
      const { result, structured, recordIds = [], rows = 0 } = await handler(args);
      audit({ ...base, outcome: 'ok', recordIds, rows, ms: Date.now() - started });
      // structured = data for a branded card. The text is always complete on its own,
      // because some Claude apps show only the text.
      return structured ? { ...text(result), structuredContent: structured } : text(result);
    } catch (e) {
      if (e instanceof SessionExpiredError && ctx.onSessionExpired) ctx.onSessionExpired();
      const known = e instanceof SessionExpiredError || e instanceof LimitError || e instanceof NotAllowedError || e instanceof WorksAppError || e instanceof UserError;
      audit({ ...base, outcome: known ? 'denied' : 'error', error: e.cause?.code ? `${e.message} (${e.cause.code})` : e.message, ms: Date.now() - started });
      if (!known) console.error(`[${toolName}]`, e);
      const network = e?.cause?.code && ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(e.cause.code);
      const msg = known ? e.message
        : e?.name === 'TimeoutError' ? 'WorksApp is not answering right now. Nothing was changed. Please try again in a moment.'
        : network ? 'WorksApp is not answering right now. Nothing was changed. Please try again in a moment.'
        : 'Something went wrong talking to WorksApp. Nothing was changed. The error was logged.';
      return { isError: true, ...text(msg) };
    }
  };
}

export class UserError extends Error {}

function redact(args) {
  const copy = { ...(args || {}) };
  if (copy.confirmation_code) copy.confirmation_code = '[present]';
  return copy;
}
