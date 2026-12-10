# -*- coding: utf-8 -*-
"""生成 eda-design-agent 参赛演示视频的帧序列（1920x1080, 15fps）。"""
import os
import shutil
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
FRAMES = os.path.join(ROOT, "frames")
RENDERS = "D:/嘉立创/PCB/renders"

W, H = 1920, 1080
FPS = 15

FONT_DIR = "C:/Windows/Fonts"


def _font(name, size):
    return ImageFont.truetype(os.path.join(FONT_DIR, name), size)


f_title = _font("msyhbd.ttc", 116)
f_sub = _font("msyh.ttc", 42)
f_tag = _font("msyhbd.ttc", 32)
f_head = _font("msyhbd.ttc", 34)
f_step = _font("msyh.ttc", 28)
f_cmd = _font("consolab.ttf", 30)
f_term = _font("msyh.ttc", 30)
f_small = _font("msyh.ttc", 25)

BG1 = (9, 15, 28)
BG2 = (18, 30, 52)
HEAD_BG = (24, 37, 59)
TERM_BG = (12, 21, 38)
TERM_HEAD = (30, 45, 72)
TEXT = (226, 232, 240)
DIM = (148, 163, 184)
ACCENT = (56, 189, 248)
OK = (52, 211, 153)
BAD = (251, 113, 133)
CMD = (163, 230, 53)


def make_bg():
    image = Image.new("RGB", (W, H), BG1)
    draw = ImageDraw.Draw(image)
    for y in range(H):
        ratio = y / H
        r = int(BG1[0] + (BG2[0] - BG1[0]) * ratio)
        g = int(BG1[1] + (BG2[1] - BG1[1]) * ratio)
        b = int(BG1[2] + (BG2[2] - BG1[2]) * ratio)
        draw.line([(0, y), (W, y)], fill=(r, g, b))
    return image


def shell_terminal(step_label):
    image = make_bg()
    draw = ImageDraw.Draw(image)
    draw.rectangle([0, 0, 8, H], fill=ACCENT)
    draw.text((40, 30), "eda-design-agent  ·  嘉立创EDA AI 设计代理演示", font=f_head, fill=TEXT)
    draw.text((W - 40, 30), step_label, font=f_step, fill=ACCENT, anchor="ra")

    draw.rounded_rectangle([40, 110, W - 40, H - 110], radius=18, fill=TERM_BG, outline=(44, 62, 92), width=2)
    draw.rectangle([40, 110, W - 40, 158], fill=TERM_HEAD)
    draw.ellipse([64, 126, 84, 146], fill=(239, 68, 68))
    draw.ellipse([94, 126, 114, 146], fill=(251, 191, 36))
    draw.ellipse([124, 126, 144, 146], fill=(34, 197, 94))
    draw.text((W - 64, 134), "PowerShell  —  eda-design-agent", font=f_small, fill=DIM, anchor="ra")
    draw.line([(60, 178), (W - 60, 178)], fill=(38, 54, 80), width=2)

    draw.text((60, H - 84), "#嘉立创EDA AI生态热身赛  ·  AI Agent 赛道  ·  全程无 GUI，CLI + MCP 驱动",
              font=f_small, fill=DIM)
    return image


def draw_line(draw, x, y, text, font, fill):
    draw.text((x, y), text, font=font, fill=fill)


def render_terminal(cmd, shown_lines, typed_len):
    image = shell_terminal("")
    draw = ImageDraw.Draw(image)
    x, y = 70, 196
    prompt = "$ "
    draw.text((x, y), prompt, font=f_cmd, fill=CMD)
    cmd_x = x + draw.textlength(prompt, font=f_cmd)
    draw.text((cmd_x, y), cmd[:typed_len], font=f_cmd, fill=TEXT)
    y += 52
    for line in shown_lines:
        if line == "":
            y += 26
            continue
        if line.startswith("+"):
            draw.text((x, y), "✔", font=f_term, fill=OK)
            draw.text((x + 34, y), line[1:].strip(), font=f_term, fill=OK)
        elif line.startswith("-"):
            draw.text((x, y), "✗", font=f_term, fill=BAD)
            draw.text((x + 34, y), line[1:].strip(), font=f_term, fill=BAD)
        elif line.startswith(">"):
            draw.text((x, y), line[1:].strip(), font=f_term, fill=ACCENT)
        else:
            draw.text((x, y), line, font=f_term, fill=TEXT)
        y += 46
    return image


def render_title(lines, shown):
    image = make_bg()
    draw = ImageDraw.Draw(image)
    draw.rectangle([0, 0, 8, H], fill=ACCENT)
    draw.rounded_rectangle([120, 300, W - 120, 760], radius=24, fill=(16, 27, 46), outline=(44, 62, 92), width=2)
    y = 350
    for index, (text, font, fill) in enumerate(lines):
        if index >= shown:
            break
        draw.text((W // 2, y), text, font=font, fill=fill, anchor="ma")
        y += 96
    if shown >= len(lines):
        draw.text((W // 2, H - 120), "#嘉立创EDA AI生态热身赛", font=f_tag, fill=ACCENT, anchor="ma")
    return image


def render_renders(reveal):
    image = shell_terminal("Step 4 / 5")
    draw = ImageDraw.Draw(image)
    draw.text((70, 190), "从零冒烟板 AgentSmokeLed：放置 → 接线 → 换件 → 建板 → 布局 → 布线，全程无 GUI",
              font=f_term, fill=TEXT)

    panels = [
        (os.path.join(RENDERS, "schematic.png"), "原理图  ·  0 error 0 warning", 60),
        (os.path.join(RENDERS, "pcb_top.png"), "PCB 顶层  ·  0 violation", 960),
    ]
    panel_top, panel_bottom = 250, 770
    for path, caption, left in panels:
        draw.rounded_rectangle([left, panel_top, left + 880, panel_bottom], radius=14,
                               fill=(10, 17, 32), outline=(44, 62, 92), width=2)
        if os.path.exists(path) and reveal >= 2:
            img = Image.open(path).convert("RGB")
            img.thumbnail((840, 460))
            ox = left + (880 - img.width) // 2
            oy = panel_top + (panel_bottom - panel_top - img.height - 40) // 2
            image.paste(img, (ox, oy))
        if reveal >= 1:
            draw.text((left + 40, panel_bottom + 18), caption, font=f_small, fill=DIM)
    if reveal >= 3:
        draw.text((70, 830), "✔ 双零门禁 pass=true    ✔ 制造文件四件套落盘核验 allOk=true",
                  font=f_term, fill=OK)
    return image


def build_frames(steps, total_frames):
    if os.path.isdir(FRAMES):
        shutil.rmtree(FRAMES)
    os.makedirs(FRAMES, exist_ok=True)
    counter = 0
    for step in steps:
        kind = step["kind"]
        total = step["frames"]
        if kind == "title":
            lines = step["lines"]
            for index in range(total):
                shown = min(len(lines), index // 12 + 1)
                render_title(lines, shown).save(os.path.join(FRAMES, "f%05d.png" % counter), "PNG")
                counter += 1
        elif kind == "terminal":
            cmd = step["cmd"]
            lines = step["lines"]
            type_frames = len(cmd)
            line_frames = step.get("line_frames", 5)
            revealed = 0
            for index in range(total):
                if index < type_frames:
                    render_terminal(cmd, [], index + 1).save(os.path.join(FRAMES, "f%05d.png" % counter), "PNG")
                else:
                    phase = index - type_frames
                    if phase % line_frames == 0 and revealed < len(lines):
                        revealed += 1
                    render_terminal(cmd, lines[:revealed], len(cmd)).save(
                        os.path.join(FRAMES, "f%05d.png" % counter), "PNG")
                counter += 1
        elif kind == "renders":
            for index in range(total):
                reveal = min(3, index // 40 + 1)
                render_renders(reveal).save(os.path.join(FRAMES, "f%05d.png" % counter), "PNG")
                counter += 1
        if counter % 120 == 0:
            print("frames %d/%d" % (counter, total_frames))
    print("done frames=%d" % counter)
    return counter


def main():
    steps = [
        {
            "kind": "title",
            "frames": 90,
            "lines": [
                ("eda-design-agent", f_title, TEXT),
                ("嘉立创EDA AI 设计代理", f_sub, DIM),
                ("真实料号校验  ·  双零门禁  ·  可下单制造输出", f_tag, ACCENT),
            ],
        },
        {
            "kind": "terminal",
            "frames": 130,
            "cmd": "node bin/eda-design-agent.js eda_status",
            "lines": [
                "",
                "CLI        D:/嘉立创/lceda-pro/lceda-pro.exe",
                "版本       4.1.126",
                "bridge     已连接  ·  versionMatch=true",
                "运行模式   HALF_OFFLINE",
            ],
        },
        {
            "kind": "terminal",
            "frames": 240,
            "cmd": "node bin/eda-design-agent.js eda_lookup_parts --args-file demo_lookup_args.json",
            "lines": [
                "",
                "C25744        0402WGF1002TCE      UNI-ROYAL(厚声)   0402   ✓ valid",
                "C2286         KT-0603R           KENTO             0603   ✓ valid",
                "C124375       HDR-M_2.54_1x2P   —                插件    ✓ valid",
                "C9900341456   MLS3042-B27-DFN-1616  —             DFN-1616",
                "- PSEUDO_C99_PART  ·  伪编号不可下单，已拦截",
            ],
        },
        {
            "kind": "terminal",
            "frames": 240,
            "cmd": "node bin/eda-design-agent.js eda_gate_full --project ...eprj3",
            "lines": [
                "",
                "原理图 DRC/ERC   0 error  ·  0 warning      19 个网络",
                "原理图网表       Protel2 分组校验通过      已保存",
                "PCB DRC          0 violation               19 个网络",
                "未布线网络       0",
                "+ pass = true   （warning 不放行）",
            ],
        },
        {
            "kind": "renders",
            "frames": 200,
        },
        {
            "kind": "terminal",
            "frames": 210,
            "cmd": "node bin/eda-design-agent.js eda_export_fab --args-file demo_export_args.json",
            "lines": [
                "",
                "Gerber      AgentRegression_Gerber.zip        57,703 B  ✓",
                "BOM         AgentRegression_BOM.xlsx          8,298 B  ✓",
                "坐标文件    AgentRegression_PickAndPlace.csv 9,262 B  ✓",
                "板信息      AgentRegression_PcbInfo.txt       722 B    ✓",
                "+ allOk = true   （逐文件落盘核验）",
            ],
        },
        {
            "kind": "title",
            "frames": 110,
            "lines": [
                ("24 个工具  ·  CLI + MCP", f_title, TEXT),
                ("github.com/WYp1026/eda-design-agent", f_sub, DIM),
                ("#嘉立创EDA AI生态热身赛", f_tag, ACCENT),
            ],
        },
    ]
    total = sum(step["frames"] for step in steps)
    build_frames(steps, total)
    print("TOTAL_FRAMES=%d FPS=%d DURATION=%.1fs" % (total, FPS, total / FPS))


if __name__ == "__main__":
    main()
