/**
 * ソースの一部を、開始行と終了行の文字列で切り出す。
 * 見つからないときは例外にして、コードを変えたのに掲載分が古いまま残ることを防ぐ。
 */
export function excerpt(source: string, start: string, end: string): string {
  const lines = source.split("\n");
  const from = lines.findIndex((line) => line.includes(start));
  const to = lines.findIndex((line, i) => i >= from && line.includes(end));
  if (from < 0 || to < 0) throw new Error(`抜粋の範囲が見つかりません: ${start} 〜 ${end}`);
  const picked = lines.slice(from, to + 1);
  const indent = Math.min(
    ...picked.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length),
  );
  return picked.map((line) => line.slice(indent)).join("\n");
}
