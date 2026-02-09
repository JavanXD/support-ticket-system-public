.PHONY: build

IMAGE_NAME ?= support-ticket-system

build:
	docker build -t $(IMAGE_NAME) .

