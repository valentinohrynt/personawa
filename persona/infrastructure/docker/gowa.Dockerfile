FROM golang:1.26-alpine3.23 AS builder
RUN apk add --no-cache gcc git musl-dev
WORKDIR /source
RUN git init -q && git remote add origin https://github.com/aldinokemal/go-whatsapp-web-multidevice.git \
    && git fetch -q --depth 1 origin 8cb1daad55c8c2df06178eb4ec4f1d3b5cb8caf9 \
    && git checkout -q FETCH_HEAD
WORKDIR /source/src
RUN go mod download
COPY infrastructure/docker/gowa-status-history.patch /tmp/status-history.patch
RUN git -C /source apply /tmp/status-history.patch \
    && go build -ldflags="-w -s" -o /whatsapp .

FROM aldinokemal2104/go-whatsapp-web-multidevice:v9.8.0
COPY --from=builder /whatsapp /app/whatsapp
