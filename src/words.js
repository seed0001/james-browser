// Words and search terms shared by long-term memory and the conversation archive.

const STOP = new Set(`a an the and or but if then else of to in on at for with from by as is are was were be been being
am do does did have has had i you he she it we they me him her us them my your his its our their this that these those
there here what who whom which when where why how not no yes so just very really can could would should will shall may
might must about into over under again also too than`.split(/\s+/));

export function words(text) {
  return (String(text ?? '').toLowerCase().match(/[a-z0-9][a-z0-9'’_-]*/g) ?? []).map((w) => w.replace(/[’]/g, "'"));
}

export function keywords(text) {
  return [...new Set(words(text).filter((w) => w.length >= 3 && !STOP.has(w)))];
}
