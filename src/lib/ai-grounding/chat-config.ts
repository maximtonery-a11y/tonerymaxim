// Server runtime only. Existing installations need only the assistant switch
// and its key. An explicit opt-out always wins, including during rollback.
export function naturalEnabled(): boolean {
  return process.env.OPENAI_ASSISTANT_ENABLED === '1' &&
    (process.env.OPENAI_API_KEY || '').trim().length >= 20 &&
    ['OPENAI_NATURAL_CHAT_ENABLED', 'OPENAI_WEB_GROUNDING_ENABLED', 'OPENAI_PRIMARY_ENABLED']
      .every(key => (process.env[key] ?? '1').trim() === '1');
}

export function tomasModel(): string {
  return process.env.OPENAI_MODEL?.trim() || 'gpt-6.2-sol';
}
