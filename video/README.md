# 演示视频

`eda-design-agent-demo.mp4`（1920×1080，15fps，约 1 分 21 秒）覆盖 6 个场景：

1. 标题页
2. `eda_status` —— CLI/bridge/运行模式体检
3. `eda_lookup_parts` —— 真实料号验真（含伪 C99 编号拦截）
4. `eda_gate_full` —— 555 板双零门禁（0 error 0 warning / 0 violation）
5. 原理图与 PCB 渲染图对比
6. `eda_export_fab` —— 制造四件套落盘核验

视频中的命令输出均来自真实调用（客户端 4.1.126，HALF_OFFLINE），非模拟。

## 重新生成

```powershell
# 1. 生成帧序列（1220 帧，输出到 video/frames/）
python video\make_demo_frames.py

# 2. 合成 MP4
ffmpeg -y -framerate 15 -i video/frames/f%05d.png `
  -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p `
  -movflags +faststart video/eda-design-agent-demo.mp4
```

脚本依赖 `PIL`（pillow）与 Windows 中文字体（`C:/Windows/Fonts/msyh.ttc`、`consolab.ttf`）；渲染图取自 `D:/嘉立创/PCB/renders/`，换本机路径时改脚本里的 `RENDERS` 常量。
