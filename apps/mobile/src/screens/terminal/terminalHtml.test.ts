import { describe, expect, it } from 'vitest';
import { rendererMessage, terminalHtml } from './terminalHtml';

describe('isolated terminal renderer', () => {
  it('bundles renderer offline with network restrictions and no automatic clipboard/link capability', () => {
    const html = terminalHtml();
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).toContain('registerOscHandler(52,()=>true)');
    expect(html).toContain('registerOscHandler(8,()=>true)');
    expect(html).toContain("event.stopImmediatePropagation()");
    expect(html).toContain("type:'paste'");
    expect(html).toContain('terminal.write(message.data');
    expect(html).toContain('new ResizeObserver(resize)');
    expect(html).not.toContain('fetch(');
  });
  it('serializes output as a JS string without HTML/script interpolation', () => {
    const data = '</script><script>alert(1)</script>\u2028\x1b[31m';
    const script = rendererMessage({ type: 'write', data });
    expect(script).not.toContain('</script>');
    const receive = (message: unknown) => message;
    const result = new Function('window', `${script}; return true;`)({ breezeTerminal: receive });
    expect(result).toBe(true);
    let received: unknown;
    new Function('window', script)({ breezeTerminal: (message: unknown) => { received = message; } });
    expect(received).toEqual({ type: 'write', data });
  });
});
