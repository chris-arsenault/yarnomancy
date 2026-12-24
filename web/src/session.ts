import { UserManager, WebStorageStateStore } from "oidc-client-ts";

type Runtime = {
  apiBaseUrl: string;
  appBaseUrl: string;
  authIssuer: string;
  authDomain: string;
  cognitoClientId: string;
};
declare global {
  interface Window {
    __APP_CONFIG__: Runtime | null;
  }
}
export const config = window.__APP_CONFIG__;
if (config === undefined) throw Error("Missing config.js");
const domain = "https://" + config?.authDomain;
const manager =
  config &&
  new UserManager({
    authority: config.authIssuer,
    client_id: config.cognitoClientId,
    redirect_uri: config.appBaseUrl + "/",
    response_type: "code",
    scope: "openid email profile",
    userStore: new WebStorageStateStore({ store: sessionStorage }),
    loadUserInfo: false,
    metadata: {
      issuer: config.authIssuer,
      authorization_endpoint: domain + "/oauth2/authorize",
      token_endpoint: domain + "/oauth2/token",
      jwks_uri: config.authIssuer + "/.well-known/jwks.json",
    },
  });
export async function signIn() {
  await manager?.signinRedirect();
}
export async function signOut() {
  if (!manager || !config) return;
  await manager.removeUser();
  const params = new URLSearchParams({
    client_id: config.cognitoClientId,
    logout_uri: config.appBaseUrl + "/",
  });
  location.assign(domain + "/logout?" + params);
}
export async function connect() {
  if (!manager) return true;
  const params = new URLSearchParams(location.search);
  if (params.has("code") || params.has("error")) {
    try {
      await manager.signinRedirectCallback();
    } finally {
      history.replaceState(null, "", location.pathname);
    }
  }
  const user = await manager.getUser();
  if (!user) return false;
  if (user.expired) await manager.signinSilent();
  return true;
}
export async function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (manager) {
    const user = await manager.getUser();
    if (!user || user.expired) {
      window.dispatchEvent(new Event("signin"));
      throw Error("Sign in to reopen the studio.");
    }
    headers.set("Authorization", "Bearer " + user.access_token);
  }
  const response = await fetch((config?.apiBaseUrl || "") + path, {
    ...init,
    headers,
  });
  if (response.status === 401) window.dispatchEvent(new Event("signin"));
  return response;
}
