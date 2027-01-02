/** For a screen everybody can see: Nguyễn Thị Lan Anh becomes Nguyễn T. L. Anh. */
export function maskName(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  if (words.length < 2) return fullName.trim();
  // Two words: the family name says less than the given one
  if (words.length === 2) return `${words[0][0]}. ${words[1]}`;
  return [
    words[0],
    ...words.slice(1, -1).map((word) => `${word[0]}.`),
    words[words.length - 1],
  ].join(' ');
}
