import '@/i18n';

import { render, screen, userEvent } from '@testing-library/react-native';

import { AvatarPicker } from './avatar-picker';

const avatars = [
  { key: 'fox', emoji: '🦊', color: '#F97316' },
  { key: 'owl', emoji: '🦉', color: '#78716C' },
];

describe('AvatarPicker', () => {
  it('exposes avatars as an accessible radio group with the selection', async () => {
    const onSelect = jest.fn();
    const user = userEvent.setup();
    await render(<AvatarPicker avatars={avatars} selected="fox" onSelect={onSelect} />);

    expect(screen.getByRole('radio', { name: 'Fox' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Owl' })).not.toBeChecked();

    await user.press(screen.getByRole('radio', { name: 'Owl' }));

    expect(onSelect).toHaveBeenCalledWith('owl');
  });
});
