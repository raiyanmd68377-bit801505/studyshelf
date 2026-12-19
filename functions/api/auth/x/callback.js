import {
  accountsReady,
  getCookie,
  verifyOpaqueState,
  createOrGetProviderUser,
  sessionCookie
} from "../../../_lib/auth.js";

function clearStateCookie() {
  return "ss_x_state=; Path=/api/auth/x; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

function redirectToLogin(request, reason) {
  const target = new URL("/evil-ai/", request.url);
  target.searchParams.set("login", reason);
  const response = new Response(null, {
    status: 302,
    headers: { "location": target.toString(), "cache-control": "no-store" }
  });
  response.headers.append("set-cookie", clearStateCookie());
  return response;
}

export async function onRequestGet({ request, env }) {
  if (!accountsReady(env) || !env.X_CLIENT_ID) return redirectToLogin(request, "setup");

  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const returnedState = url.searchParams.get("state") || "";
  const savedState = await verifyOpaqueState(getCookie(request, "ss_x_state"), env);
  if (!code || !savedState || savedState.state !== returnedState) {
    return redirectToLogin(request, "state");
  }

  try {
    const redirectUri = env.X_REDIRECT_URI || new URL("/api/auth/x/callback", request.url).toString();
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: savedState.verifier
    });
    const headers = {
      "content-type": "application/x-www-form-urlencoded",
      "accept": "application/json"
    };

    if (env.X_CLIENT_SECRET) {
      headers.authorization = "Basic " + btoa(env.X_CLIENT_ID + ":" + env.X_CLIENT_SECRET);
    } else {
      form.set("client_id", env.X_CLIENT_ID);
    }

    const tokenResponse = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers,
      body: form
    });
    if (!tokenResponse.ok) return redirectToLogin(request, "token");
    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token) return redirectToLogin(request, "token");

    const profileResponse = await fetch(
      "https://api.x.com/2/users/me?user.fields=profile_image_url",
      {
        headers: {
          "authorization": "Bearer " + tokenData.access_token,
          "accept": "application/json"
        }
      }
    );
    if (!profileResponse.ok) return redirectToLogin(request, "profile");
    const profile = (await profileResponse.json()).data;
    if (!profile?.id) return redirectToLogin(request, "profile");

    const user = await createOrGetProviderUser(env, "x", profile.id, {
      email: "",
      displayName: String(profile.name || profile.username || "X user"),
      pictureUrl: String(profile.profile_image_url || "")
    });

    const response = new Response(null, {
      status: 302,
      headers: {
        "location": new URL("/evil-ai/?login=success", request.url).toString(),
        "cache-control": "no-store",
        "set-cookie": await sessionCookie(user.id, env)
      }
    });
    response.headers.append("set-cookie", clearStateCookie());
    return response;
  } catch {
    return redirectToLogin(request, "error");
  }
}
