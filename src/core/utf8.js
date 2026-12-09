// Text from UTF-8 bytes; the screen savers' JavaScript engines have no TextDecoder.

export function textFromBytes(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let code = b;
    let more = 0;
    if (b >= 0xf0) [code, more] = [b & 0x07, 3];
    else if (b >= 0xe0) [code, more] = [b & 0x0f, 2];
    else if (b >= 0xc0) [code, more] = [b & 0x1f, 1];
    while (more-- > 0 && i < bytes.length) code = (code << 6) | (bytes[i++] & 0x3f);
    text += String.fromCodePoint(code);
  }
  return text;
}
