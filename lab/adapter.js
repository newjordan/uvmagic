// Application-specific integration points. Patch ONLY an in-memory snapshot,
// and fail closed on bundle drift. No proprietary game assets in the package.
function once(text, needle, change) {
  const at = text.indexOf(needle);
  if (at < 0 || at !== text.lastIndexOf(needle)) throw Error(`Wanderglass revision mismatch at ${needle}`);
  return text.slice(0,at) + change + text.slice(at+needle.length);
}

export function integrate(source) {
  const begin = source.lastIndexOf('<script>');
  const end = source.lastIndexOf('</script>');
  let game = source.slice(begin+8,end);
  game = once(game,'function q0(t,e,o,n=[])',
    'function q0(...args){return uvLab.program(R,uvOriginal,...args)}function uvOriginal(t,e,o,n=[])');
  // Classify once when the model is registered. Use a spare scalar already
  // sent by the native renderer so there is no extra per-draw uniform call.
  game = once(game,'dt.trYaw=ct.trYaw||0','dt.uvSurface=uvLab.classify(ct.name),dt.trYaw=ct.trYaw||0');
  game = once(game,'t.models2Delight??1,0)', 't.models2Delight??1,yt.uvSurface)');
  return source.slice(0,begin+8) + `import('/lab/runtime.js').then(async ({setup})=>{
    const uvLab = await setup();\n` + game + `\n});` + source.slice(end);
}
