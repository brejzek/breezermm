import { describe, expect, it, vi } from 'vitest';
import {
  chunkTextForInjection,
  sendSpecialKey,
  sendSoftwareText,
  textToKeyEvents,
} from './keyboardProtocol';
import {
  activeModifiersList,
  createInitialModifiers,
  toggleModifier,
} from './modifierState';

describe('keyboardProtocol & modifierState', () => {
  it('cycles modifier states off -> latched -> locked -> off and consumes only latched', () => {
    let mods = createInitialModifiers();
    expect(activeModifiersList(mods)).toEqual([]);

    mods = toggleModifier(mods, 'ctrl');
    expect(mods.ctrl).toBe('latched');
    mods = toggleModifier(mods, 'shift');
    mods = toggleModifier(mods, 'shift');
    expect(mods.shift).toBe('locked');
    expect(activeModifiersList(mods)).toEqual(['ctrl', 'shift']);

    const handle = {
      sendTypeText: vi.fn(() => true),
      sendKeyPress: vi.fn(),
    };
    mods = sendSpecialKey('tab', mods, handle);
    expect(handle.sendKeyPress).toHaveBeenCalledWith('tab', ['ctrl', 'shift'], false);
    expect(mods.ctrl).toBe('off');
    expect(mods.shift).toBe('locked');
  });

  it('chunks Unicode text at 2000 UTF-16 units without splitting surrogate pairs', () => {
    const emoji = '🚀'; // 2 UTF-16 code units
    const text = emoji.repeat(1001); // 2002 units
    const chunks = chunkTextForInjection(text, 2000);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBe(2000);
    expect(chunks[1]).toBe(emoji);
  });

  it('prefers type_text for plain text and falls back to key_press synthesis when unavailable or chorded', () => {
    const handle = {
      sendTypeText: vi.fn(() => true),
      sendKeyPress: vi.fn(),
    };
    let mods = createInitialModifiers();

    mods = sendSoftwareText('Hello 世界', mods, handle);
    expect(handle.sendTypeText).toHaveBeenCalledWith('Hello 世界');
    expect(handle.sendKeyPress).not.toHaveBeenCalled();

    // With Ctrl latched, routes through key_press chord instead of type_text
    mods = toggleModifier(mods, 'ctrl');
    mods = sendSoftwareText('c', mods, handle);
    expect(handle.sendKeyPress).toHaveBeenCalledWith('c', ['ctrl'], false);
    expect(mods.ctrl).toBe('off');

    // With accessory Shift latched, routes through key_press so Shift applies to lowercase input
    mods = toggleModifier(mods, 'shift');
    mods = sendSoftwareText('a', mods, handle);
    expect(handle.sendKeyPress).toHaveBeenCalledWith('a', ['shift'], false);
    expect(mods.shift).toBe('off');

    // With Win (meta) latched, sends Windows shortcut chord
    mods = toggleModifier(mods, 'meta');
    mods = sendSoftwareText('r', mods, handle);
    expect(handle.sendKeyPress).toHaveBeenCalledWith('r', ['meta'], false);
    expect(mods.meta).toBe('off');

    // Fallback when agent does not support typeText
    const legacyHandle = {
      sendTypeText: vi.fn(() => false),
      sendKeyPress: vi.fn(),
    };
    sendSoftwareText('A!', mods, legacyHandle);
    expect(legacyHandle.sendKeyPress).toHaveBeenNthCalledWith(1, 'a', ['shift'], false);
    expect(legacyHandle.sendKeyPress).toHaveBeenNthCalledWith(2, '1', ['shift'], false);
    expect(textToKeyEvents('a\r\nb').length).toBe(3);
  });
});
