\getenv app_password APP_DB_PASSWORD
CREATE ROLE rideshot_app LOGIN PASSWORD :'app_password';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE rideshot TO rideshot_app;
GRANT USAGE ON SCHEMA public TO rideshot_app;
