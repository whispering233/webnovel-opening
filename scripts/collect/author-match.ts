import type { Author } from '../../packages/schema/src/index.ts';

export type MatchAuthorInput = {
  authors: Author[];
  platformId: string;
  platformAuthorId: string | null;
  name: string;
};

export type MatchAuthorResult = {
  author: Author;
  created: boolean;
  changed: boolean;
};

export const matchAuthor = (input: MatchAuthorInput): MatchAuthorResult => {
  const { authors, platformId, platformAuthorId, name } = input;

  if (platformAuthorId !== null) {
    const byPlatformId = authors.find((author) => author.platformAuthorIds[platformId] === platformAuthorId);
    if (byPlatformId) {
      if (byPlatformId.name !== name) {
        throw new Error(`平台作者 id ${platformAuthorId} 已属于「${byPlatformId.name}」，与页面上的「${name}」不一致`);
      }
      return { author: byPlatformId, created: false, changed: false };
    }
  }

  const byName = authors.find((author) => author.name === name);
  if (byName) {
    if (platformAuthorId === null) return { author: byName, created: false, changed: false };
    const existing = byName.platformAuthorIds[platformId];
    if (existing !== undefined && existing !== platformAuthorId) {
      throw new Error(`作者「${name}」在 ${platformId} 已登记平台作者 id ${existing}，与页面的 ${platformAuthorId} 不一致`);
    }
    byName.platformAuthorIds[platformId] = platformAuthorId;
    return { author: byName, created: false, changed: existing === undefined };
  }

  if (platformAuthorId === null) {
    throw new Error(`作者「${name}」缺少平台作者 id，无法生成稳定的 author id，请手工录入`);
  }

  const author: Author = {
    id: `${platformId}-a${platformAuthorId}`,
    name,
    aliases: [],
    platformAuthorIds: { [platformId]: platformAuthorId },
    notes: null,
  };
  authors.push(author);
  return { author, created: true, changed: false };
};
