"""Validate a course and copy the offline learning site into a new folder."""
import argparse
import json
from pathlib import Path
import re
import shutil


TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "template"
SLUG = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
IMAGE = re.compile(r"[a-z0-9][a-z0-9_-]{0,70}\.(?:png|jpe?g|webp|gif)")


def require(condition, location, message):
    if not condition:
        raise ValueError(f"{location}：{message}")


def fields(item, location, names):
    require(isinstance(item, dict), location, "需要对象")
    for name in names.split():
        value = item.get(name)
        require(isinstance(value, str) and value.strip(), f"{location}.{name}", "需要非空文字")


def items(item, key, location, needed=False):
    value = item.get(key, [])
    require(isinstance(value, list) and (value or not needed), f"{location}.{key}", "需要列表" if not needed else "需要非空列表")
    return value


def text_items(item, key, location, needed=False):
    values = items(item, key, location, needed)
    require(all(isinstance(line, str) and line.strip() for line in values), f"{location}.{key}", "列表项需要非空文字")
    return values


def identify(value, used, location):
    require(isinstance(value, str) and len(value) <= 64 and SLUG.fullmatch(value), location, "ID 须由小写字母开头，只用小写字母、数字和连字符，最多 64 字符")
    require(value not in {"constructor", "prototype"}, location, "请换一个 ID")
    require(value not in used, location, f"重复 ID {value}")
    used.add(value)


def check_example(example, location):
    fields(example, location, "stem origin answer pitfalls")
    text_items(example, "steps", location, needed=True)


def verify(course, media_root):
    fields(course, "course", "id title scope")
    identify(course["id"], set(), "course.id")
    text_items(course, "limitations", "course")
    source_ids, chapter_ids, lesson_ids, question_ids = set(), set(), set(), set()
    images, lesson_chapters = {}, {}
    for source in items(course, "sources", "course", needed=True):
        fields(source, "source", "id name")
        identify(source["id"], source_ids, "source.id")
        require(not re.search(r"[\\/:]", source["name"]), "source.name", "只填写材料文件名或短标题")

    def references(item, location, needed):
        for ref in items(item, "sources", location, needed):
            fields(ref, f"{location}.source", "id location")
            require(ref["id"] in source_ids, location, f"未登记材料 {ref['id']}")

    def figures(item, location):
        for figure in items(item, "figures", location):
            fields(figure, f"{location}.figure", "file alt caption")
            name = figure["file"]
            require(IMAGE.fullmatch(name), location, "图片须使用 images 内的 PNG、JPEG、WebP 或 GIF 文件名")
            path = (media_root / name).resolve()
            require(path.is_relative_to(media_root) and path.is_file(), location, f"缺少图片或路径越界 {name}")
            images[name] = path

    for chapter in items(course, "chapters", "course", needed=True):
        fields(chapter, "chapter", "title brief")
        number = chapter.get("id")
        require(type(number) is int and 0 < number <= 9999, "chapter.id", "需要正整数，最大为 9999")
        require(number not in chapter_ids, "chapter.id", f"重复章号 {number}")
        chapter_ids.add(number)
        if "check" in chapter:
            check_example(chapter["check"], f"chapter {number}.check")

    for lesson in items(course, "lessons", "course", needed=True):
        fields(lesson, "lesson", "id title intro body example exampleOrigin pitfalls")
        location = f"lesson {lesson['id']}"
        identify(lesson["id"], lesson_ids, location)
        number = lesson.get("ch")
        require(type(number) is int and number in chapter_ids, location, "未登记的章号")
        lesson_chapters[lesson["id"]] = number
        if "supplement" in lesson:
            fields(lesson, location, "supplement")
        references(lesson, location, needed=True)
        figures(lesson, location)
        check_example(lesson.get("check"), f"{location}.check")
    require(set(lesson_chapters.values()) == chapter_ids, "chapters", "每个可学习章节至少需要一个知识点，缺材料的章节写进 limitations")

    for question in items(course, "questions", "course"):
        fields(question, "question", "id type lesson stem origin standardAnswer answerOrigin beginnerExplanation")
        location = f"question {question['id']}"
        identify(question["id"], question_ids, location)
        require(question["lesson"] in lesson_chapters, location, "未登记的知识点")
        require(type(question.get("ch")) is int and question["ch"] == lesson_chapters[question["lesson"]], location, "题目章号与知识点不匹配")
        if "level" in question:
            fields(question, location, "level")
        if "hints" in question:
            hints = text_items(question, "hints", location, needed=True)
            require(len(hints) == 3, location, "分级提示需要 3 条")
        if question["type"] == "单选":
            options = text_items(question, "options", location, needed=True)
            require(2 <= len(options) <= 8 and len(set(options)) == len(options), location, "单选须有 2–8 项不同选项")
            correct = question.get("correct")
            require(type(correct) is int and 0 <= correct < len(options), location, "答案索引从 0 开始，且必须对应现有选项")
            if "feedback" in question:
                feedback = text_items(question, "feedback", location, needed=True)
                require(len(feedback) == len(options), location, "选项反馈数量须与选项数一致")
        else:
            require(not {"options", "correct", "feedback"}.intersection(question), location, "主观题使用站内答案和本人自评")

    for practical in items(course,"practicals","course"):
        fields(practical,"practical","title body origin")
        references(practical,"practical",needed=False)
        figures(practical,"practical")
    return images


def build(course_path, output, check_only):
    course_path = course_path.resolve()
    course = json.loads(course_path.read_text(encoding="utf-8-sig"))
    media_root = course_path.parent / "images"
    if not media_root.is_dir():
        media_root = course_path.parent / "dist" / "media"
    images = verify(course, media_root.resolve())
    if check_only:
        return
    output = (output or Path(f"{course['id']}-study-site")).absolute()
    output.parent.mkdir(parents=True, exist_ok=True)
    base = output
    suffix = 1
    while True:
        try:
            output.mkdir()
            break
        except FileExistsError:
            suffix += 1
            output = base.with_name(f"{base.name}-{suffix}")
    # JSON is used as data in an external script. HTML is rendered by the template.
    data = json.dumps(course, ensure_ascii=False, indent=2)
    shutil.copytree(TEMPLATE, output, dirs_exist_ok=True, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    (output / "course.json").write_text(data + "\n", encoding="utf-8")
    (output / "dist" / "course.js").write_text(f"window.StudyCourse = {data};\n", encoding="utf-8")
    if images:
        media = output / "dist" / "media"
        media.mkdir()
        for name, source in images.items():
            shutil.copyfile(source, media / name)
    print(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("course", type=Path, help="课程 JSON。图片放在同目录下的 images/")
    parser.add_argument("--out", type=Path, help="新的学习站目录，默认在当前目录使用课程 ID")
    parser.add_argument("--check", action="store_true", help="只校验，不生成")
    args = parser.parse_args()
    try:
        build(args.course, args.out, args.check)
    except (ValueError, OSError) as exc:
        parser.exit(1, f"生成失败：{exc}\n")
