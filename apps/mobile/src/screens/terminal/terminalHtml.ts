import { XTERM_JS, XTERM_CSS, FIT_JS } from './xtermAssets.generated';

/** Entire renderer is bundled. Remote bytes only enter Terminal.write(), never HTML. */
export function terminalHtml(): string {
  const script = (value: string) => value.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-breeze-terminal'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'"><style>${XTERM_CSS}html,body,#terminal{margin:0;width:100%;height:100%;overflow:hidden;background:#071217} .xterm{padding:5px;box-sizing:border-box;height:100%}</style></head><body><div id="terminal"></div><script nonce="breeze-terminal">${script(XTERM_JS)}</script><script nonce="breeze-terminal">${script(FIT_JS)}</script><script nonce="breeze-terminal">
const post=(value)=>window.ReactNativeWebView.postMessage(JSON.stringify(value));
const terminal=new Terminal({fontSize:14,scrollback:2000,allowProposedApi:false,allowTransparency:false,cursorBlink:true,theme:{background:'#071217',foreground:'#e4edef'},linkHandler:{activate:()=>{}}});
const fit=new FitAddon.FitAddon(); terminal.loadAddon(fit); terminal.open(document.getElementById('terminal'));
terminal.parser.registerOscHandler(52,()=>true);
terminal.parser.registerOscHandler(8,()=>true);
terminal.onData(data=>post({type:'input',data}));
terminal.onResize(size=>post({type:'resize',...size}));
document.addEventListener('paste',event=>{event.preventDefault();event.stopImmediatePropagation();const data=event.clipboardData?.getData('text/plain')||'';if(data)post({type:'paste',data});},true);
document.addEventListener('click',event=>{if(event.target.closest('a'))event.preventDefault();},true);
window.open=()=>null;
let fitting=false;
const resize=()=>{if(fitting)return;fitting=true;requestAnimationFrame(()=>{fitting=false;try{fit.fit();}catch{}});};
new ResizeObserver(resize).observe(document.getElementById('terminal'));
window.visualViewport?.addEventListener('resize',resize);
window.breezeTerminal=(message)=>{
 if(message.type==='write')terminal.write(message.data,()=>post({type:'written'}));
 else if(message.type==='focus')terminal.focus();
 else if(message.type==='font'){terminal.options.fontSize=message.size;resize();}
 else if(message.type==='copy')post({type:'selection',data:terminal.getSelection()});
 else if(message.type==='clear')terminal.clear();
 else if(message.type==='reset')terminal.reset();
};
resize();post({type:'ready'});
</script></body></html>`;
}

export function rendererMessage(message: object): string {
  return `window.breezeTerminal?.(${JSON.stringify(message).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')});true;`;
}
