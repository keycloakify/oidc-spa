import "reflect-metadata";
import { Body, Controller, Get, Header, Module, Post, Req, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter, type NestNodeApplication } from "@nestjs/platform-node";
import { toFetchHandler } from "srvx/node";
import { getTodosStore, type TodoItem } from "../../data/todos/index.js";
import { AuthGuard, type AuthenticatedRequest } from "./oidc.js";

const BASE_PATH = "/api/nestjs" as const;

@Controller(BASE_PATH)
@UseGuards(AuthGuard)
class TodosController {
    @Get("todos")
    @Header("Cache-Control", "no-store")
    async list(@Req() req: AuthenticatedRequest) {
        const { user } = req;
        return getTodosStore().readTodos({ userId: user.id });
    }

    @Post("todos")
    @Header("Cache-Control", "no-store")
    async add(@Req() req: AuthenticatedRequest, @Body() body: { name: string }) {
        const { user } = req;
        const store = getTodosStore();
        const todos = await store.readTodos({ userId: user.id });
        const todo: TodoItem = { id: Date.now(), name: body.name };
        await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
        return todo;
    }
}

@Module({ controllers: [TodosController] })
class AppModule {}

async function bootstrap() {
    const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter());
    await app.init();
    return toFetchHandler(app.getHttpAdapter().getInstance());
}

const handler = bootstrap();

export default {
    BASE_PATH,
    async fetch(request: Request) {
        const handle = await handler;
        return handle(request);
    }
};
