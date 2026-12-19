/** Pick which button a browser confirm/prompt chose. */
export function chooseAlertButton<T extends { text?: string; style?: string }>(buttons: T[], confirmed: boolean, typed?: string | null): T | undefined {
  const cancel = buttons.find((b) => b.style === 'cancel');
  const actions = buttons.filter((b) => b.style !== 'cancel');
  if (!confirmed) return cancel ?? buttons[0];
  if (actions.length <= 1) return actions[0] ?? buttons[buttons.length - 1];
  const n = Number((typed ?? '').trim());
  if (Number.isInteger(n) && n >= 1 && n <= actions.length) return actions[n - 1];
  return cancel ?? actions[0];
}
