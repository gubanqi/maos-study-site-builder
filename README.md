# mao’s-study-site-builder

一个用于 Codex 的中文学科学习站生成 Skill。将课件、笔记和习题整理成章节讲解、带答案的练习和材料覆盖报告。生成的网站自带笔记、错题复测和学习记录备份，默认在本机运行。

## 使用

1. 把本仓库下载或克隆到 Codex 的用户级 Skill 目录下，文件夹名称用 `maos-study-site-builder`。常用目录是 `~/.agents/skills/`。
2. 在 Codex 打开目标课程的工作区，附上资料并发送：`$maos-study-site-builder 用附件生成「课程名称」学习站。`
3. 按生成报告启动本机服务。样站运行依赖 Python 3.10 或更新版本。默认地址为 `http://127.0.0.1:8767/`。

课程结构与 Markdown 语法见 [教学与课程数据格式](references/teaching-standards.md)。模板随附库的许可证位于 `assets/template/dist/`。
