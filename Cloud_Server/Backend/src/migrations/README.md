# MongoDB migrations

MongoDB does not use relational DDL migrations. Use ordered, idempotent migration scripts for data transformations and index changes. Record each applied migration in `schema_migrations` with its name and applied timestamp. Never edit production documents manually. Current Phase 1 schemas are managed by Mongoose models; production index creation should be run as a controlled deployment step.
