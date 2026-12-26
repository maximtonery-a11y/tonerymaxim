export function photoConfig() {
  const key = (process.env.OPENAI_API_KEY || '').trim();
  const usd = Number(process.env.TM_PHOTO_MONTHLY_USD ?? '10');
  const enabled =
    process.env.TM_PHOTO_AI_ENABLED === '1' && key.length >= 20 && Number.isFinite(usd) && usd > 0;
  return { enabled, key, usd };
}
