.PHONY: run dev build test seed bench eval lint down logs

run:
	docker compose up --build

down:
	docker compose down -v

logs:
	docker compose logs -f

dev:
	npm run dev

build:
	npm run build

lint:
	npm run lint

seed:
	npm run seed

test:
	npm test

bench:
	npm run bench

eval:
	npm run eval
