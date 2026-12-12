# Deploy TambolaWin on Hostinger Premium

TambolaWin runs as a PHP 8.3 application with MariaDB and prebuilt React pages.

## Deploy from GitHub

1. In hPanel, open the **Git** settings for your **Custom PHP/HTML** website. Select this repository, branch `hostinger`, and deployment directory `public_html`. Use **Redeploy** if the connection is already configured. This branch includes the built frontend and a root `index.php`.
2. Select PHP 8.3 or later and create a MariaDB database and database user in hPanel. Enable `pdo_mysql`, `curl`, and `openssl`. USDT quotes use `bcmath`. Migrated scrypt passwords use `sodium`.
3. In hPanel SSH, copy the configuration template to the domain directory, outside `public_html`. Add the database credentials, admin credentials, and a random `JWT_SECRET` of at least 32 characters.

   ```sh
   cd ~/domains/tambolawin.com
   cp -n public_html/tambola-private/config.example.php tambola-config.php
   ```

4. After filling in `tambola-config.php`, run `php public_html/tambola-private/install.php`. Check `/api/health` for `"ok":true` and sign in at `/admin`. Set up the payment gateways before accepting deposits.
5. When setting up the draw cron job below, use the Git deployment path `public_html/tambola-private/cron.php`. Keep `tambola-config.php` outside Git so future deployments can reuse it.

For Google sign-in and password resets, put the Firebase fields and `MAIL_FROM` in `tambola-config.php` as described below.

## Deploy using the archive

The archive contains `public_html` for the domain's web root and `tambola-private` for the PHP application and database settings.

1. Use a **Custom PHP/HTML** website in hPanel and select PHP 8.3 or a later supported version. Create a database and a database user in **Databases → Management**. Enable `pdo_mysql`, `curl`, and `openssl`. USDT quotes also use `bcmath`, and migrated scrypt passwords use `sodium`.
2. Pause the earlier Git deployment for this website, if it is still configured. Extract the archive in the domain folder with File Manager or SSH, so `public_html` and `tambola-private` are siblings. Upload the built files, including `public_html/.htaccess`. For an existing website, keep a backup of the previous files before changing the document root.
3. Copy `tambola-private/config.example.php` to `tambola-private/config.php`. Fill in the MariaDB host, database, username and password from hPanel. Set a random `JWT_SECRET` of at least 32 characters and enter an admin username and a password of at least 12 characters.
4. In hPanel SSH, run the installer from the domain folder.

   ```sh
   cd ~/domains/tambolawin.com
   php tambola-private/install.php
   ```

5. Open `/api/health` on the domain. It should return JSON with `"ok":true`. Open `/admin` and sign in with the credentials from the private configuration. Add and select your payment gateways before accepting deposits.

For Google sign-in, set the four Firebase fields in `config.php` to your Firebase Web app values and add the deployed hostname to Firebase Authentication's authorized domains. For email password resets, set `MAIL_FROM` to an address that your account is configured to send from.

## Run unattended draws

Room and lobby requests advance due draws. To keep the draw running when there are no active viewers, add a **Custom** hPanel cron job with a one-minute schedule. Use your account and domain path in the command.

```sh
/usr/bin/php /home/u123456789/domains/tambolawin.com/tambola-private/cron.php --watch-minute
```

The command checks for due draws for up to 54 seconds and exits. Room updates, claims, and refunds use MariaDB row locks, so polling and cron can run together. The live room polls every 1.5 seconds while visible.

All rooms require at least half their tickets sold to start. When a scheduled draw falls short, the next check cancels it and refunds each purchase. Run `php php/tests/room-start.php` from the source repository with a configured test database to check manual starts, scheduled starts, and refunds using temporary tables.

## Build the upload folder locally

```sh
npm ci --prefix client --include=dev
npm run build:hostinger
```

The command prints the folder containing the upload files. To produce the files for the `hostinger` deployment branch, run `npm run build:hostinger:git`. Node.js is used during this local build. Hostinger serves the generated pages with PHP.

## Migrate an existing PostgreSQL database

Use a fresh MariaDB database. During cutover, stop writes to the PostgreSQL app so that sales, wallet movements, and prizes stay consistent. Run `install.php --schema-only`, then run the importer from a machine that can reach both databases with PHP's `pdo_mysql` and `pdo_pgsql` extensions enabled.

Set `SOURCE_PG_DSN`, `SOURCE_PG_USER`, and `SOURCE_PG_PASSWORD` privately. The destination comes from the private configuration. A PostgreSQL PDO DSN looks like `pgsql:host=localhost;port=5432;dbname=tambolawin`.

```sh
php tambola-private/migrate-postgres.php
```

The importer keeps IDs and data together in a single MariaDB transaction. Existing password digests work with PHP Sodium and are upgraded when the user signs in. Pending password reset codes expire during migration. If older data contains duplicate verified deposit references, the import rolls back so the conflicting payments can be reconciled first.
