/** Ghép class Tailwind, bỏ giá trị rỗng. */
export const cx = (...a) => a.flat().filter(Boolean).join(' ');
