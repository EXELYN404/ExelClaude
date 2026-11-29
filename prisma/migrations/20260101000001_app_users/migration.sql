-- GoTrue's auth schema owns the unqualified name `users`. Keep the application
-- profile table under `app_users` so admin createUser() and auth triggers cannot
-- resolve to the wrong table.
ALTER TABLE "users" RENAME TO "app_users";
ALTER INDEX "users_pkey" RENAME TO "app_users_pkey";
ALTER INDEX "users_email_key" RENAME TO "app_users_email_key";
