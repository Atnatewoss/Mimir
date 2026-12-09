import type { Metadata } from "@farm.js/core";
import { notFound } from "@farm.js/core/navigation";
import { environment, isDev, isVercel } from "../../lib/env";

// Dynamic on purpose: a static build would try to prerender the 404 branch.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dev view",
  robots: { index: false, follow: false },
};

/**
 * Scratch page for experiments. It is on under `farm dev` and anywhere
 * `DEV_VIEW=1` is set. Unset deployments answer 404.
 */
export default function DevViewPage() {
  if (!isDev) notFound();

  return (
    <div className="landing">
      <header className="site-header">
        <nav className="wrap site-nav" aria-label="Main">
          <a className="brand" href="/">
            <img className="brand-mark" src="/logo-badge.png" alt="" width="24" height="24" />
            <span>Mimir</span>
          </a>
          <a href="/">Home</a>
          <a href="/docs">Docs</a>
        </nav>
      </header>

      <main id="main">
        <div className="wrap">
          <section className="hero">
            <p className="eyebrow">Dev only</p>
            <h1>Dev view</h1>
            <h2 className="hero-line">
              A scratch page for experiments. Add whatever you are testing, then reload. It is on
              under <code>farm dev</code> and on deployments where `DEV_VIEW=1` is set.
            </h2>
          </section>

          <section className="section">
            <h2>Environment</h2>
            <dl className="stats">
              <div>
                <dt>Mode</dt>
                <dd>{environment}</dd>
                <span>from NODE_ENV and VERCEL_ENV</span>
              </div>
              <div>
                <dt>Dev view</dt>
                <dd>{isDev ? "On" : "Off"}</dd>
                <span>farm dev or DEV_VIEW=1</span>
              </div>
              <div>
                <dt>Vercel</dt>
                <dd>{isVercel ? "Yes" : "No"}</dd>
                <span>VERCEL is set</span>
              </div>
            </dl>
          </section>

          <section className="section">
            <h2>Experiments</h2>
            <aside className="status">
              <p>
                Nothing here yet. Put your components and styles in this page, and keep the
                site-wide classes from <code>src/app/globals.css</code> so the result matches the
                rest of the site.
              </p>
            </aside>
          </section>
        </div>
      </main>
    </div>
  );
}
