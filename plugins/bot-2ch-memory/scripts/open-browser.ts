type Child = { readonly on: (event: 'error', listener: (error: Error) => void) => unknown; readonly unref: () => void };

type SpawnOptions = { readonly detached: true; readonly stdio: 'ignore'; readonly shell: false; readonly windowsVerbatimArguments: boolean };

export type Spawn = (command: string, args: readonly string[], options: SpawnOptions) => Child;

type Opener = { readonly command: string; readonly args: readonly string[]; readonly verbatim: boolean };

/** cmd would cut an unquoted URL at its first &, so on Windows it goes quoted and verbatim. */
export const openerFor = (platform: NodeJS.Platform, url: URL): Opener => {
  switch (platform) {
    case 'win32':
      return { command: 'cmd', args: ['/c', 'start', '""', `"${url.href}"`], verbatim: true };
    case 'darwin':
      return { command: 'open', args: [url.href], verbatim: false };
    default:
      return { command: 'xdg-open', args: [url.href], verbatim: false };
  }
};

/** Best effort: the login prints the URL as well, so a missing opener is not an error. */
export const openBrowser = (url: URL, spawn: Spawn, platform: NodeJS.Platform): void => {
  const { command, args, verbatim } = openerFor(platform, url);
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', shell: false, windowsVerbatimArguments: verbatim });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // the URL is already printed for the user to open by hand
  }
};
