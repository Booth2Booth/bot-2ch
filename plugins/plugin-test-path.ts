/** relative() reads both separators on Windows and ignores the drive letter's case; vitest writes test paths with '/'. */
export const isPluginTest = (path: { readonly relative: (from: string, to: string) => string }, root: string, testPath: string): boolean =>
  path.relative(root, testPath).split(/[\\/]/)[0] === 'plugins';
