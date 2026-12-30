/** 公開リポジトリのURL。 */
export const REPO_URL = "https://github.com/0924haruto12/pariel";

/** 開発者の表示名と連絡先。表示名は構造化データだけに使う。links は sameAs にも使うので、メールは分ける。 */
export const PROFILE: { name: string; email: string; links: Array<{ label: string; href: string }> } = {
  name: "0924h",
  email: "contact@0924h.com",
  links: [
    { label: "0924h.com", href: "https://0924h.com/" },
    { label: "GitHub", href: "https://github.com/0924haruto12" },
  ],
};
