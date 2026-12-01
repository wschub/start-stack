import { apiUrl } from "./config";

/** Esqueleto mínimo: la aplicación real llega en la fase siguiente. */
export function App() {
  return (
    <main>
      <h1>front-mockup</h1>
      <p>
        API: <code>{apiUrl()}</code>
      </p>
    </main>
  );
}
