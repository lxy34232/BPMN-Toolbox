"""检查发布包的离线资源与许可文件。传入只含本次构建结果的目录。"""
from pathlib import Path
import sys
from zipfile import ZipFile


def check_wheel(directory: Path) -> None:
    root = Path(__file__).resolve().parents[1]
    wheels = list(directory.glob("bpmn2graphml-*.whl"))
    if len(wheels) != 1:
        raise SystemExit(f"{directory} 中需要且只能有一个 bpmn2graphml wheel")
    with ZipFile(wheels[0]) as wheel:
        metadata = next(n for n in wheel.namelist() if n.endswith(".dist-info/METADATA"))
        info = metadata.rsplit("/", 1)[0]
        expected = {f"{info}/licenses/{name}": root / name for name in (
            "LICENSE", "THIRD_PARTY_NOTICES.md",
            "bpmn2graphml/viewer/vendor/bpmn-js/LICENSE",
            "bpmn2graphml/viewer/vendor/elkjs/LICENSE")}
        expected["bpmn2graphml/_elk_runner.js"] = root / "bpmn2graphml/_elk_runner.js"
        viewer = root / "bpmn2graphml/viewer"
        for file in viewer.rglob("*"):
            if file.is_file() and not file.name.startswith("."):
                expected[file.relative_to(root).as_posix()] = file
        for entry, source in expected.items():
            if entry not in wheel.namelist() or wheel.read(entry) != source.read_bytes():
                raise SystemExit(f"发布包缺少文件或文件内容不一致：{entry}")
    print(f"{wheels[0].name} 通过检查，共核对 {len(expected)} 项资源与许可。")


if __name__ == "__main__":
    check_wheel(Path(sys.argv[1]))
