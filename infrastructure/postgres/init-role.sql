\getenv app_password APP_DB_PASSWORD
CREATE ROLE ridephoto_app LOGIN PASSWORD :'app_password';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE ridephoto TO ridephoto_app;
GRANT USAGE ON SCHEMA public TO ridephoto_app;
