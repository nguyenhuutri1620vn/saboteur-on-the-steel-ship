# Build context: repository root (see infra/docker-compose.yml).
# The plugin MUST be built with the pluginbuilder image whose tag matches the Nakama image.
ARG NAKAMA_VERSION=3.42.0

FROM heroiclabs/nakama-pluginbuilder:${NAKAMA_VERSION} AS builder
ENV GO111MODULE=on CGO_ENABLED=1
WORKDIR /backend
COPY server/ .
RUN go build --trimpath --buildmode=plugin -o /backend/steelmutiny.so .

FROM heroiclabs/nakama:${NAKAMA_VERSION}
COPY --from=builder /backend/steelmutiny.so /nakama/data/modules/
COPY infra/nakama/local.yml /nakama/data/
