import { Link } from "react-router";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/main/examples/manual-setup";

export default function Home() {
    return (
        <article className="home-guide">
            <h1>oidc-spa without the Vite plugin</h1>
            <p>
                oidc-spa has to initialize before the rest of your app. Its Vite plugin takes care of
                that by wrapping your entry point. You can also write that small entry point yourself, if
                you use another bundler or want control over how your app loads.
            </p>
            <p>
                This example uses webpack. If you use Vite, there is less to configure: see{" "}
                <a href={`${sourceUrl}/README.md#using-vite`}>Using Vite</a>.
            </p>
            <section aria-labelledby="setup-heading">
                <h2 id="setup-heading">How to set it up</h2>
                <ol>
                    <li>
                        <h3>Initialize oidc-spa, then load the app</h3>
                        <p>
                            <a href={`${sourceUrl}/src/main.earlyInit.ts`}>
                                <code>src/main.earlyInit.ts</code>
                            </a>{" "}
                            calls <code>oidcEarlyInit()</code> with the security defenses you want, then
                            lazily imports <code>src/main.tsx</code>.
                        </p>
                        <pre>
                            <code>{`const { shouldLoadApp } = oidcEarlyInit({
    BASE_URL: process.env.BASE_URL!,
    securityDefenses: {
        ...browserRuntimeFreeze(),
        ...tokenSubstitution(),
        ...DPoP({ mode: "auto" })
    }
});

if (shouldLoadApp) {
    import("./main");
}`}</code>
                        </pre>
                        <p className="guide-note">
                            Keep the import of your app dynamic. A static import would run your code and
                            its dependencies before the defenses are in place.
                        </p>
                    </li>
                    <li>
                        <h3>Make it the webpack entry</h3>
                        <p>
                            <a href={`${sourceUrl}/webpack.config.js`}>
                                <code>webpack.config.js</code>
                            </a>{" "}
                            uses the new file as its entry, and defines <code>BASE_URL</code>, the path
                            your app is hosted under.
                        </p>
                        <pre>
                            <code>{`entry: "./src/main.earlyInit.ts"`}</code>
                        </pre>
                    </li>
                    <li>
                        <h3>Name the JavaScript files as oidc-spa expects</h3>
                        <p>
                            Token substitution also stops scripts from downloading your app's own
                            JavaScript files with <code>fetch()</code>. It recognizes them by their name,
                            which must follow the convention used by Vite.
                        </p>
                        <pre>
                            <code>{`output: {
    filename: "assets/[name]-[contenthash:8].js",
    chunkFilename: "assets/[name]-[contenthash:8].js"
}`}</code>
                        </pre>
                    </li>
                </ol>
            </section>
            <p>
                From there, you use oidc-spa as you would with the plugin. Open the{" "}
                <Link to="/todo-list">todo list</Link> to try signing in and calling the API.
            </p>
            <footer className="guide-links">
                <a href="https://docs.oidc-spa.dev/">oidc-spa documentation ↗</a>
                <a href={sourceUrl}>Browse the example source ↗</a>
            </footer>
        </article>
    );
}
