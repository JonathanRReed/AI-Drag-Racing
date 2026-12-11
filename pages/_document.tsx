import fs from 'node:fs';
import path from 'node:path';
import { Html, Head, Main, NextScript } from 'next/document';

function readThemeBootScript(): string | null {
  try {
    const code = fs.readFileSync(path.join(process.cwd(), 'public', 'site-theme.js'), 'utf8').trim();
    if (!code || code.toLowerCase().includes('</script')) return null;
    return code;
  } catch {
    return null;
  }
}

const themeBootScript = readThemeBootScript();

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        {/* Theme boots inline before paint so neither theme flashes and first paint does not wait on a blocking script fetch. */}
        {themeBootScript ? (
          <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        ) : (
          <script src="/site-theme.js" />
        )}
        <meta name="theme-color" content="#090b0a" />
        <link rel="preload" href="/fonts/nebula-sans/NebulaSans-Book-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/nebula-sans/NebulaSans-Semibold-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        {/* The page heading is set in the display face, so it is part of first paint. */}
        <link rel="preload" href="/fonts/archivo/ArchivoExpanded-Italic-Variable.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="icon" href="/Favicon/favicon.ico" sizes="any" />
        <link rel="icon" href="/Favicon/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/Favicon/apple-touch-icon.png" />
        <link rel="manifest" href="/Favicon/site.webmanifest" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
