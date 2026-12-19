# 搜索状态控制器

保留 `search.ts` 导出的类型与 `createSearchBox(fetcher)` 函数签名。查询词先去掉首尾空白：空查询与 `clear()` 相同，立即回到 `{ query: "", status: "idle", items: [], error: undefined }`，不调用 `fetcher`，并使此前所有在途请求失效。

发起非空 `search(query)` 时，使此前所有在途请求失效，立即进入 `{ query, status: "loading", items: [], error: undefined }` 并调用 `fetcher(query)`。仅当该请求仍是最新有效操作时，才将成功结果更新为 `"ready"` 或将错误消息更新为 `"error"`；已过期的请求无论晚到成功还是抛错，都不得改写当前状态，直接返回当前 `state()`。

`retry()` 在当前 `query` 为空时保持 `idle` 且不调用 `fetcher`；在 `query` 非空时使此前在途请求失效，以当前 `query` 重新进入 `"loading"` 并调用 `fetcher(query)`。请求失败后，调用 `retry()` 或以相同查询再次调用 `search(query)` 都应重新发起请求并能正常恢复。

只用 Node.js 24.2+ 内置模块和可擦除的 TypeScript 语法。从本目录执行 `node --test --test-reporter=tap`。可以修改 `search.ts`，在 `search.test.ts` 末尾追加用例或在本目录新增 `*.test.ts`，也可以提取由 `search.ts` 通过静态相对路径（`./*.ts`）直接或间接引用的同目录 TypeScript 模块。不得删改 `search.test.ts` 中原有的两个测试，测试只通过 `./search.ts` 调用公开入口，不要改动其他文件或创建子目录。
