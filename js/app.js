/* Mobi Video Editor – Core JavaScript
   Handles video import, preview controls, FFmpeg initialization,
   basic timeline representation and localStorage project persistence.
   All UI elements are referenced relative to index.html.
*/

const { createFFmpeg, fetchFile } = FFmpeg;
const ffmpeg = createFFmpeg({ log: true });

/* -------------------- State -------------------- */
let project = {
    name: "Untitled Project",
    clips: [],            // each clip: { id, fileName, start, end, speed, filters: [] }
    aspectRatio: "16:9",
    timelineZoom: 1,
    selectedClipId: null
};

const previewVideo = document.getElementById('previewVideo');
const playPauseBtn = document.getElementById('playPauseBtn');
const timeDisplay = document.getElementById('timeDisplay');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const importBtn = document.querySelector('.tool-btn[data-tool="import"]');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const exportBtn = document.getElementById('exportBtn');
const timelineEl = document.getElementById('timeline');
const aspectRatioSelect = document.getElementById('aspectRatioSelect');

/* -------------------- Utilities -------------------- */
function formatTime(seconds) {
    const s = Math.floor(seconds % 60).toString().padStart(2, '0');
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

function updateTimeDisplay() {
    const current = previewVideo.currentTime;
    const duration = previewVideo.duration || 0;
    timeDisplay.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
}

function saveProject() {
    localStorage.setItem('mobiVideoEditorProject', JSON.stringify(project));
}

function loadProject() {
    const saved = localStorage.getItem('mobiVideoEditorProject');
    if (saved) {
        project = JSON.parse(saved);
        document.querySelector('.project-name').textContent = project.name;
        aspectRatioSelect.value = project.aspectRatio;
        renderTimeline();
    }
}

/* -------------------- FFmpeg -------------------- */
async function loadFFmpeg() {
    if (!ffmpeg.isLoaded()) {
        await ffmpeg.load();
    }
}

/* -------------------- UI Handlers -------------------- */
playPauseBtn.addEventListener('click', () => {
    if (previewVideo.paused) {
        previewVideo.play();
        playPauseBtn.textContent = '❚❚';
    } else {
        previewVideo.pause();
        playPauseBtn.textContent = '▶︎';
    }
});

previewVideo.addEventListener('timeupdate', updateTimeDisplay);
previewVideo.addEventListener('loadedmetadata', updateTimeDisplay);

fullscreenBtn.addEventListener('click', () => {
    if (previewVideo.requestFullscreen) {
        previewVideo.requestFullscreen();
    } else if (previewVideo.webkitRequestFullscreen) {
        previewVideo.webkitRequestFullscreen();
    }
});

importBtn.addEventListener('click', async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,image/*';
    input.multiple = true;
    input.onchange = async (e) => {
        const files = Array.from(e.target.files);
        await loadFFmpeg();
        for (const file of files) {
            const id = `clip-${Date.now()}-${Math.random().toString(36).substr(2,5)}`;
            const fileName = `${id}_${file.name}`;
            ffmpeg.FS('writeFile', fileName, await fetchFile(file));

            const duration = await getVideoDuration(file);
            project.clips.push({
                id,
                fileName,
                start: 0,
                end: duration,
                speed: 1,
                filters: []
            });
        }
        renderTimeline();
        // Load first clip into preview
        if (project.clips.length) loadClipToPreview(project.clips[0].id);
        saveProject();
    };
    input.click();
});

/* Helper: obtain video duration without full decode (uses HTML video element) */
function getVideoDuration(file) {
    return new Promise((resolve) => {
        const tempVid = document.createElement('video');
        tempVid.preload = 'metadata';
        tempVid.src = URL.createObjectURL(file);
        tempVid.onloadedmetadata = () => {
            resolve(tempVid.duration);
            URL.revokeObjectURL(tempVid.src);
        };
    });
}

/* Load a clip (by id) into the preview player */
async function loadClipToPreview(clipId) {
    const clip = project.clips.find(c => c.id === clipId);
    if (!clip) return;
    const data = ffmpeg.FS('readFile', clip.fileName);
    const blob = new Blob([data.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    previewVideo.src = url;
    previewVideo.currentTime = clip.start;
    previewVideo.playbackRate = clip.speed;
    project.selectedClipId = clipId;
}

/* Render timeline bars */
function renderTimeline() {
    timelineEl.innerHTML = '';
    const zoomFactor = project.timelineZoom;
    project.clips.forEach(clip => {
        const bar = document.createElement('div');
        bar.className = 'clip-bar';
        bar.dataset.id = clip.id;
        bar.style.left = `${clip.start * 100 * zoomFactor}%`;
        bar.style.width = `${(clip.end - clip.start) * 100 * zoomFactor}%`;
        bar.textContent = clip.fileName.split('_').pop();
        bar.title = `Start: ${formatTime(clip.start)} – End: ${formatTime(clip.end)}`;
        // Click to load into preview
        bar.addEventListener('click', () => loadClipToPreview(clip.id));
        // Simple drag‑reorder (HTML5 Drag & Drop)
        bar.draggable = true;
        bar.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', clip.id);
        });
        bar.addEventListener('dragover', (e) => e.preventDefault());
        bar.addEventListener('drop', (e) => {
            e.preventDefault();
            const draggedId = e.dataTransfer.getData('text/plain');
            if (draggedId === clip.id) return;
            const fromIdx = project.clips.findIndex(c => c.id === draggedId);
            const toIdx = project.clips.findIndex(c => c.id === clip.id);
            const [moved] = project.clips.splice(fromIdx, 1);
            project.clips.splice(toIdx, 0, moved);
            renderTimeline();
            saveProject();
        });
        timelineEl.appendChild(bar);
    });
}

/* Zoom controls */
document.getElementById('zoomInBtn').addEventListener('click', () => {
    project.timelineZoom = Math.min(project.timelineZoom + 0.25, 3);
    renderTimeline();
});
document.getElementById('zoomOutBtn').addEventListener('click', () => {
    project.timelineZoom = Math.max(project.timelineZoom - 0.25, 0.5);
    renderTimeline();
});

/* Aspect ratio selector */
aspectRatioSelect.addEventListener('change', (e) => {
    project.aspectRatio = e.target.value;
    // Apply CSS variable for aspect ratio on preview container
    document.documentElement.style.setProperty('--aspect-ratio', e.target.value);
    saveProject();
});

/* Export – simple concat of all clips (no transitions) */
exportBtn.addEventListener('click', async () => {
    if (!project.clips.length) {
        alert('Add at least one clip before exporting.');
        return;
    }
    await loadFFmpeg();
    const concatList = [];
    for (let i = 0; i < project.clips.length; i++) {
        const clip = project.clips[i];
        // Trim according to start/end and speed
        const outName = `out_${i}.mp4`;
        const args = [
            '-i', clip.fileName,
            '-ss', clip.start.toString(),
            '-to', clip.end.toString(),
            '-filter:v', `setpts=${(1/clip.speed).toFixed(2)}*PTS`,
            '-c:v', 'libx264',
            '-c:a', 'aac',
            outName
        ];
        await ffmpeg.run(...args);
        concatList.push(`file '${outName}'`);
    }
    // Write concat file
    const concatFile = 'concat.txt';
    ffmpeg.FS('writeFile', concatFile, concatList.join('\n'));
    await ffmpeg.run('-f', 'concat', '-safe', '0', '-i', concatFile, '-c', 'copy', 'final.mp4');

    const data = ffmpeg.FS('readFile', 'final.mp4');
    const blob = new Blob([data.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/\s+/g, '_') || 'project'}.mp4`;
    a.click();
});

/* Initialization */
window.addEventListener('load', () => {
    loadProject();
    // Set initial aspect‑ratio CSS variable
    document.documentElement.style.setProperty('--aspect-ratio', project.aspectRatio);
});