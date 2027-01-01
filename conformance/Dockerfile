# Runner image for the Eolent conformance suite.
# The --add-host option lets the container reach a backend on the Docker host on Linux; Docker Desktop does not need it.
#
#   docker build -f conformance/Dockerfile -t eolent-conformance .
#   docker run --rm --add-host=host.docker.internal:host-gateway \
#     -e EOLENT_BASE_URL=http://host.docker.internal:8080 \
#     -e EOLENT_TOKEN_TENANT_A=... -e EOLENT_TOKEN_TENANT_B=... -e EOLENT_TOKEN_TENANT_A_LIMITED=... \
#     -e EOLENT_TOKEN_HOST=... -e EOLENT_TOKEN_HOST_SWITCH=... \
#     [-e EOLENT_GROUP_TOKEN_URL=... -e EOLENT_PERMISSION_SERVICE_URL=... -e EOLENT_TOKEN_EXTERNAL=...] \
#     -v "$PWD/my-fixtures.json:/fixtures.json:ro" -e EOLENT_FIXTURES=/fixtures.json \
#     eolent-conformance
# The image has Node.js only. A fixtures file with importedModule.directUpdate needs a SQL client for the command in
# EOLENT_SQL_COMMAND: build an image FROM this one that adds it, or run the suite with Node.js where the client is.
FROM node:25-alpine
WORKDIR /conformance
COPY conformance/lib ./lib
COPY conformance/tests ./tests
COPY conformance/fixtures ./fixtures
COPY spec/supported-cultures.json ./supported-cultures.json
USER node
<<<<<<< HEAD
CMD ["node", "--test", "tests/tenancy.test.mjs", "tests/problem-details.test.mjs", "tests/permissions.test.mjs", "tests/api-conventions.test.mjs", "tests/localization.test.mjs", "tests/audit.test.mjs", "tests/bound-tenant.test.mjs", "tests/imported-entities.test.mjs", "tests/groups.test.mjs", "tests/external-grants.test.mjs", "tests/jobs.test.mjs", "tests/single-mode.test.mjs", "tests/secret-settings.test.mjs", "tests/webhooks.test.mjs", "tests/incoming-webhooks.test.mjs", "tests/mail.test.mjs", "tests/files.test.mjs", "tests/lines.test.mjs", "tests/history.test.mjs", "tests/bulk.test.mjs"]
=======
CMD ["node", "--test", "tests/tenancy.test.mjs", "tests/problem-details.test.mjs", "tests/permissions.test.mjs", "tests/api-conventions.test.mjs", "tests/localization.test.mjs", "tests/audit.test.mjs", "tests/bound-tenant.test.mjs", "tests/imported-entities.test.mjs", "tests/groups.test.mjs", "tests/external-grants.test.mjs", "tests/jobs.test.mjs", "tests/single-mode.test.mjs", "tests/secret-settings.test.mjs", "tests/webhooks.test.mjs", "tests/incoming-webhooks.test.mjs", "tests/mail.test.mjs", "tests/files.test.mjs", "tests/lines.test.mjs", "tests/history.test.mjs", "tests/work-queue.test.mjs", "tests/kafka.test.mjs"]
>>>>>>> pr/public-images
