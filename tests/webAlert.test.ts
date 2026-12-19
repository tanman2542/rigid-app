import { describe, expect, it } from 'vitest';
import { chooseAlertButton } from '../src/lib/webAlertChoice.ts';

describe('web alert buttons', () => {
  const buttons = [
    { text: 'Stay clocked in', style: 'cancel' as const },
    { text: 'Clock out' },
  ];
  it('confirm runs the action button', () => {
    expect(chooseAlertButton(buttons, true)?.text).toBe('Clock out');
  });
  it('cancel keeps the cancel button', () => {
    expect(chooseAlertButton(buttons, false)?.text).toBe('Stay clocked in');
  });
  it('a numbered prompt picks among several actions', () => {
    const many = [
      { text: 'Cancel', style: 'cancel' as const },
      { text: 'Open shifts' },
      { text: 'Clock out now', style: 'destructive' as const },
    ];
    expect(chooseAlertButton(many, true, '2')?.text).toBe('Clock out now');
    expect(chooseAlertButton(many, true, '')?.text).toBe('Cancel');
  });
});
