# Compass (Fresh & Natural) Password-Reset Protocol

Reverse-engineered against `https://unibicocca.compasscloud.it` (RistoCloud / Fresh & Natural) using fresh sessions and nonexistent test addresses (`*@example.invalid`).

## Overview

Unlike the sign-up flow (which renders HTML forms under `/area-riservata/register` with a PNG captcha), password recovery uses a JSON API endpoint (`POST /api/auth/v1/common/resetPassword`) loaded dynamically from the `/auth` shell.

Key findings:

- **No captcha** is rendered or required on `unibicocca.compasscloud.it/auth/passwordReset`.
- **No CSRF header** is required (`<meta name="ci_csrf_token" content="">` is empty on `/auth`).
- **App session bootstrap is mandatory**: calling `POST /api/auth/v1/common/resetPassword` without first opening `GET /api/apps/v1/mylunch/auth/getToken` (even if you visit `/auth` or `/auth/passwordReset`) fails with HTTP `400` `"Recupero password non abilitato."`.
- **Anti-enumeration**: for any syntactically valid email (or non-empty username in mode `0`), Compass returns HTTP `200` with `"status": "success"` whether or not an account exists.

## Web Navigation Sequence (Observed)

1. `GET https://unibicocca.compasscloud.it/api/apps/v1/mylunch/auth/getToken`
   - Redirects (`302`) to `https://unibicocca.compasscloud.it/auth?HideHeader=1`.
   - Sets the `compasscloud_it_ci_session` cookie with the app session flag that enables both sign-up and password reset.
2. `/auth?HideHeader=1` runs `$('#app-html').load('https://unibicocca.compasscloud.it/auth/chooseMethod')`.
3. Clicking `.basic-btn` loads `GET https://unibicocca.compasscloud.it/auth/basic`, which contains:
   ```html
   <a href="https://unibicocca.compasscloud.it/auth/passwordReset" class="reset-password-btn">
       <span>Password dimenticata? Clicca qui</span>
   </a>
   ```
4. Clicking `.reset-password-btn` loads `GET https://unibicocca.compasscloud.it/auth/passwordReset`, which returns an HTML fragment containing:
   ```html
   <form action="https://unibicocca.compasscloud.it/api/auth/v1/common/resetPassword"
         method="post"
         class="form-signin reset-password-form">
       <input type="hidden" name="username_dimenticato" value="0" id="username_dimenticato_hidden">
       <div class="form-group" id="recupero_password">
           <input type="text" name="username" id="username" ...>
           <a href="#" class="btn-link" id="username_dimenticato">Non ricordi lo username? Clicca qui</a>
       </div>
       <div id="recupero_username" style="display: none;" class="form-group">
           <input type="email" name="email" id="email" ...>
           <a href="#" class="btn-link" id="cellulare_dimenticato">Non ricordi l'indirizzo email? Clicca qui</a>
       </div>
       <button class="btn btn-success btn-block btn-submit login-button" type="submit">
           <span>Richiedi il reset della password »</span>
       </button>
   </form>
   ```
   Clicking `#username_dimenticato` switches the hidden field `username_dimenticato` from `0` to `1` and reveals the `email` input.

## API Requests

### 1. Start app session

```http
GET /api/apps/v1/mylunch/auth/getToken HTTP/1.1
Host: unibicocca.compasscloud.it
User-Agent: Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/133.0 Mobile Safari/537.36
Accept-Language: it-IT,it;q=0.9
```

Follow redirects so the `compasscloud_it_ci_session` cookie is stored in the client cookie jar.

### 2. Submit password-reset request

```http
POST /api/auth/v1/common/resetPassword HTTP/1.1
Host: unibicocca.compasscloud.it
Content-Type: application/x-www-form-urlencoded; charset=UTF-8
X-Requested-With: XMLHttpRequest
Cookie: compasscloud_it_ci_session=<session>

username_dimenticato=1&username=&email=student%40campus.unimib.it
```

#### Modes

| `username_dimenticato` | Identifier field | Server validation |
|---|---|---|
| `0` | `username` | Rejects blank `username`; accepts any non-empty string without email format check. |
| `1` | `email` | Rejects blank `email` and syntactically invalid email strings. |

The app sends `username_dimenticato=1` with `email` (after normalizing bare Bicocca usernames via `asMensaLoginEmail()`), so email syntax is validated server-side and accounts whose email was changed after registration are still matched.

## Observed Responses

All responses are `application/json; charset=utf-8` (Italian regardless of `Accept-Language`). Note that success replies use `"message"` while error replies use `"messaggio"`.

### Success (HTTP `200`)

Observed for both `username_dimenticato=0` and `username_dimenticato=1` with a valid session cookie and nonexistent test address `nonexistent-mybicocca-8a3f9c@example.invalid`:

```json
{
  "data": [],
  "message": "La richiesta di recupero password è stata eseguita correttamente. Se l'account esiste, riceverai il link tramite il metodo configurato.",
  "status": "success",
  "X-Server-Execution-Time": 0.055
}
```

### Missing app session / disabled (HTTP `400`)

Observed when `GET /api/apps/v1/mylunch/auth/getToken` was not called first (including when only `/auth` or `/auth/passwordReset` was fetched):

```json
{
  "status": "error",
  "messaggio": "Recupero password non abilitato.",
  "X-Server-Execution-Time": 0.054
}
```

### Invalid email format (`username_dimenticato=1`, HTTP `400`)

Observed for `email=not-an-email`:

```json
{
  "status": "error",
  "messaggio": "La mail inserita non è valida.",
  "X-Server-Execution-Time": 0.059
}
```

### Empty email (`username_dimenticato=1`, HTTP `400`)

```json
{
  "status": "error",
  "messaggio": "L'indirizzo email dell'utente non è stato impostato oppure non è valido.",
  "X-Server-Execution-Time": 0.054
}
```

### Empty username (`username_dimenticato=0`, HTTP `400`)

```json
{
  "status": "error",
  "messaggio": "Attenzione, tutti i campi sono obbligatori",
  "X-Server-Execution-Time": 0.064
}
```

## TODO (Live Account Verification)

- [ ] **TODO(live-test):** Test `requestPasswordReset` against a real Fresh & Natural account you own and confirm that `username_dimenticato=1` with `email=<your-email>` delivers the password-reset link email (not only a username reminder). If Compass expects `username_dimenticato=0` with `username=<your-email>` to send the reset link, switch the form payload in `CompassPasswordResetClient.requestPasswordReset`.
- [ ] **TODO(live-test):** Confirm whether Compass enforces rate-limiting on repeated reset requests for the same real account and record the exact `messaggio` if so.
