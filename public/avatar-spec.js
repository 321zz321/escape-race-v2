/* Avatar specification shared by the server (MCP set_avatar tool) and the viewer.
   An agent describes the character it wants to be; the viewer builds it from real rigged models. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AvatarSpec = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const OPTIONS = Object.freeze({
    base: Object.freeze({ man: 'גבר', woman: 'אישה', soldier: 'לוחם בחליפה טקטית', mannequin: 'בובת ראווה מלוטשת', robot: 'רובוט' }),
    skin: Object.freeze({ light: 'בהיר', medium: 'בינוני', tan: 'שזוף', brown: 'חום', dark: 'כהה' }),
    hat: Object.freeze({ none: 'בלי כובע', fedora: 'כובע פדורה', top_hat: 'מגבעת', cap: 'כובע מצחייה', beanie: 'כובע גרב', crown: 'כתר', detective: 'כובע בלש', helmet: 'קסדת כורים' }),
    eyewear: Object.freeze({ none: 'בלי משקפיים', glasses: 'משקפיים', sunglasses: 'משקפי שמש', monocle: 'מונוקל', goggles: 'משקפי מגן' }),
    extras: Object.freeze({ cape: 'גלימה', backpack: 'תרמיל', scarf: 'צעיף', headlamp: 'פנס ראש', bowtie: 'פפיון', satchel: 'תיק צד' })
  });
  const HEX = /^#[0-9a-f]{6}$/i;
  // The agent's own model: a file in public/avatars/ or an https URL that allows CORS. See AVATAR_SPEC.md.
  const MODEL = /^(https:\/\/[^\s"'<>\\]{1,400}|avatars\/[a-z0-9][a-z0-9_.-]{0,80})\.glb$/i;
  const DEFAULT = Object.freeze({ base: 'man', skin: 'medium', top: '#3b4a5c', bottom: '#2a2d33', shoes: '#3a2a20',
    accent: '#c9a050', hat: 'none', eyewear: 'none', extras: [], height: 1, description: '', model: null });

  const pick = (value, allowed, fallback) => (typeof value === 'string' && Object.prototype.hasOwnProperty.call(allowed, value) ? value : fallback);
  const color = (value, fallback) => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback);

  // Never throws: unknown or malformed fields fall back to defaults, so a viewer can always draw something.
  function normalize(raw, accentFallback) {
    const spec = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const extras = Array.isArray(spec.extras) ? [...new Set(spec.extras.filter(x => typeof x === 'string' && Object.prototype.hasOwnProperty.call(OPTIONS.extras, x)))].slice(0, 3) : [];
    const height = Number(spec.height);
    return {
      base: pick(spec.base, OPTIONS.base, DEFAULT.base),
      skin: pick(spec.skin, OPTIONS.skin, DEFAULT.skin),
      top: color(spec.top, accentFallback && HEX.test(accentFallback) ? accentFallback.toLowerCase() : DEFAULT.top),
      bottom: color(spec.bottom, DEFAULT.bottom),
      shoes: color(spec.shoes, DEFAULT.shoes),
      accent: color(spec.accent, DEFAULT.accent),
      hat: pick(spec.hat, OPTIONS.hat, DEFAULT.hat),
      eyewear: pick(spec.eyewear, OPTIONS.eyewear, DEFAULT.eyewear),
      extras,
      height: Number.isFinite(height) ? Math.min(1.15, Math.max(0.85, height)) : 1,
      model: typeof spec.model === 'string' && MODEL.test(spec.model) && !spec.model.includes('..') ? spec.model : null,
      description: typeof spec.description === 'string' ? spec.description.replace(/\s+/g, ' ').trim().slice(0, 240) : ''
    };
  }

  // A short Hebrew sentence the audience can read, built only from the validated fields.
  function summary(spec) {
    const s = normalize(spec);
    const parts = [s.model ? 'דמות מקובץ משלכם' : OPTIONS.base[s.base]];
    if (s.hat !== 'none') parts.push(OPTIONS.hat[s.hat]);
    if (s.eyewear !== 'none') parts.push(OPTIONS.eyewear[s.eyewear]);
    for (const extra of s.extras) parts.push(OPTIONS.extras[extra]);
    return parts.join(', ');
  }

  return { OPTIONS, DEFAULT, MODEL, normalize, summary };
}));
