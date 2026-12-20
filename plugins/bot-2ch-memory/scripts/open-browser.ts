type Child = { readonly on: (event: 'error', listener: (error: Error) => void) => unknown; readonly unref: () => void };

type SpawnOptions = { readonly detached: true; readonly stdio: 'ignore'; readonly shell: false };

export type Spawn = (command: string, args: readonly string[], options: SpawnOptions) => Child;

type Opener = { readonly command: string; readonly args: readonly string[] };

/** No shell anywhere, and the URL is one argv entry: cmd /c start would read & and %VAR% in it. */
export const openerFor = (platform: NodeJS.Platform, url: URL): Opener => {
  switch (platform) {
    case 'win32':
      return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url.href] };
    case 'darwin':
      return { command: 'open', args: [url.href] };
    default:
      return { command: 'xdg-open', args: [url.href] };
  }
};

/** Best effort: the login prints the URL as well, so a missing opener is not an error. */
export const openBrowser = (url: URL, spawn: Spawn, platform: NodeJS.Platform): void => {
  const { command, args } = openerFor(platform, url);
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', shell: false });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // the URL is already printed for the user to open by hand
  }
};
