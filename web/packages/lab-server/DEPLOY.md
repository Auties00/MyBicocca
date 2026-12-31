# Putting the Lab server online

The `mybicocca-admin` Worker serves the admin app on `admin.mybicocca.it`, behind Cloudflare Access,
and the same data to phones and labtools on `lab-api.mybicocca.it`, with a token each. Until the
secrets below are set it refuses everyone, so nothing is exposed halfway through these steps. Only the
announcement and its images are open to all, at `lab-api.mybicocca.it/announcement`.

## Once

1. **Files.** R2 object storage → Overview → Create bucket. Name it `mybicocca-lab`, and under
   Location choose _Specify jurisdiction_ → _European Union_. This can't be changed later.
2. **Ways to log in.** Zero Trust → Integrations → Identity providers → Add new identity provider.
   - One-time PIN (a code by email) and Passkeys need no settings.
   - GitHub needs an OAuth app: on GitHub, Settings → Developer settings → OAuth Apps → New OAuth app.
     The homepage is `https://<team>.cloudflareaccess.com`, and the callback is the URL Cloudflare
     shows. Copy its Client ID into _App ID_, generate a client secret and copy that too, save, then
     choose _Finish setup_ and authorize it.
   - People are told apart by email, whichever way they log in. _Test_, next to GitHub, shows the
     address it passes on: that one has to be in the policy below.
3. **Who gets in.** Zero Trust → Access controls → Applications → Create new application →
   Self-hosted and private.
   - Public hostname: subdomain `admin`, domain `mybicocca.it`, no path.
   - Policy: action _Allow_, include _Emails_, and list everyone who may come in, whatever
     they may do there.
   - Login methods: turn off _Accept all available identity providers_ and pick the ones from step 2.
     Instant authentication skips the choice between them, so leave it off unless there is only one.
4. **First deploy**, from a computer with Node 22.19 or newer, in the `web/` of the checkout that has
   this file (without `apps/admin/wrangler.jsonc` it is the wrong one):

   ```sh
   npm run build:admin
   cd apps/admin
   npx wrangler login     # opens the browser, once per computer
   npx wrangler deploy
   ```

   It creates both hostnames, which take a few minutes to answer. `https://admin.mybicocca.it` must
   then ask you to log in, and `https://lab-api.mybicocca.it/lab/api/me` must answer 401.

5. **Secrets.** Workers & Pages → `mybicocca-admin` → Settings → Variables and Secrets → Add, each of
   type _Secret_:

   | Name                 | Value                                                             |
   | -------------------- | ----------------------------------------------------------------- |
   | `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, without a slash at the end |
   | `ACCESS_AUD`         | the application's Audience (AUD) tag, shown on it in Zero Trust   |
   | `LAB_EDITORS`        | your own email: always an admin, who can then choose the others   |

6. **Data.** Open <https://admin.mybicocca.it/lab>, sign in, and on Phones choose _Pair a phone_. Then,
   with labtools:

   ```sh
   labtools pair <code>
   labtools push-venue <inventory.csv> --venue <venue> --assets <Lab assets>          # shows what it would send
   labtools push-venue <inventory.csv> --venue <venue> --assets <Lab assets> --send
   ```

## The app's numbers

App, Announcements, Support and the App tile on Home need two more keys. Each works alone, and until
it is there its pages say that they aren't connected. Adding one takes effect at once, without a deploy.
Only admins see these pages at first; under Permissions they can be added to a tag.

**Cloudflare**, for the services, the usage and the support codes:

1. <https://dash.cloudflare.com/profile/api-tokens> → Create Token. Name it `mybicocca-admin`. Under
   Policies choose _Start from scratch_ → _Start with an Account policy_.
2. Choose the account that has the `mybicocca` Worker, and of its permissions only _Account Analytics_,
   _Read_. Leave the IP address filter empty, as the Worker's address changes.
3. Continue to summary → Create Token, and keep the page open: the token is shown only once.
4. Workers & Pages → `mybicocca-admin` → Settings → Variables and Secrets → Add, both of type _Secret_:

   | Name                         | Value                                                                          |
   | ---------------------------- | ------------------------------------------------------------------------------ |
   | `CLOUDFLARE_ANALYTICS_TOKEN` | the token                                                                      |
   | `CLOUDFLARE_ACCOUNT_ID`      | the Account ID: what follows `dash.cloudflare.com/` in the dashboard's address |

**Google**, for the crashes and the announcements, also those that the web app shows:

1. In the [Google Cloud console](https://console.cloud.google.com/) choose the Firebase project, and
   under APIs & Services → Library enable _Firebase Crashlytics API_ and _Firebase Remote Config API_.
2. IAM & Admin → Service Accounts → Create service account. Name it `mybicocca-admin` and give it the
   roles _Firebase Crashlytics Viewer_ and _Firebase Remote Config Admin_, and no others.
3. Open it → Keys → Add key → Create new key → JSON. The browser downloads a file.
4. Add it as a _Secret_ named `FIREBASE_KEY` to the `mybicocca-admin` Worker, as above: the value is
   everything in the file. Then delete the file, also from the recycle bin.

The second role may change every setting in Remote Config, not only the announcement, as Google has no
smaller one. The server changes nothing else, and refuses if someone changed the settings meanwhile.
To take a key back, delete the token at Cloudflare, or the key of the service account at Google.

## Later

- **Deploying again** happens by itself when a change reaches `main` (`web-admin.yml`). If it says the API
  token lacks a permission, that token needs _Workers Scripts: Edit_ and _Workers R2 Storage: Edit_ on
  the account, and _Workers Routes: Edit_ on the zone.
- **Letting someone in** takes the Access policy. After their first visit they show up on the People
  page with the tag _Viewer_, and get other tags there. What each tag allows is chosen on Permissions.
  Someone with two emails needs both in the policy, and becomes one person under Edit → their pencil →
  _Link another login_.
- **Taking someone out:** take all their tags away on People, and remove the phones and computers they
  paired on the Lab's Phones page, as those don't go through Access. Then remove all their emails from the policy, and revoke their
  session under Zero Trust → Team & Resources → Users.
- **A lost phone:** Remove on the Phones page cuts it off at once.
- **Backups** are written to the bucket every day something changed, under `backups/`. The last 30 days
  can also be brought back by Cloudflare itself (Durable Objects point-in-time recovery).
