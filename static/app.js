const state = {
  map: null,
  image: null,
  rooms: [],
  activeRoomIndex: -1,
  mode: "polygon",
  scale: 1,
};

const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");
const mapSelect = document.getElementById("mapSelect");
const roomNameInput = document.getElementById("roomNameInput");
const yawInput = document.getElementById("yawInput");
const statusText = document.getElementById("statusText");
const roomList = document.getElementById("roomList");
const yamlPreview = document.getElementById("yamlPreview");

const colors = ["#2d9cdb", "#eb5757", "#27ae60", "#f2c94c", "#9b51e0", "#00a896"];

function setStatus(message) {
  statusText.textContent = message;
}

async function loadMaps() {
  const response = await fetch("/api/maps");
  const data = await response.json();
  mapSelect.innerHTML = "";
  for (const name of data.maps) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    mapSelect.appendChild(option);
  }
  if (data.maps.length) {
    await loadMap(data.maps[0]);
  } else {
    setStatus("No .yaml maps found in maps/.");
  }
}

async function loadMap(name) {
  const response = await fetch(`/api/map/${encodeURIComponent(name)}`);
  state.map = await response.json();
  state.rooms = state.map.rooms || [];
  state.activeRoomIndex = state.rooms.length ? 0 : -1;
  state.image = new Image();
  state.image.onload = () => {
    fitCanvas();
    syncRoomForm();
    renderRoomList();
    redraw();
    updatePreview();
    setStatus(`Loaded ${name}. Click New Room, then click corners on the map.`);
  };
  state.image.src = state.map.image_url;
}

function fitCanvas() {
  if (!state.image) return;
  const shell = document.getElementById("canvasShell");
  const availableWidth = Math.max(320, shell.clientWidth - 24);
  const availableHeight = Math.max(320, shell.clientHeight - 24);
  const widthScale = availableWidth / state.image.width;
  const heightScale = availableHeight / state.image.height;
  state.scale = Math.max(1, Math.min(widthScale, heightScale));
  canvas.width = state.image.width * state.scale;
  canvas.height = state.image.height * state.scale;
}

function activeRoom() {
  if (state.activeRoomIndex < 0) return null;
  return state.rooms[state.activeRoomIndex] || null;
}

function newRoom() {
  const room = {
    name: uniqueRoomName("room"),
    polygon: [],
    navigate_pose: null,
  };
  state.rooms.push(room);
  state.activeRoomIndex = state.rooms.length - 1;
  state.mode = "polygon";
  syncRoomForm();
  renderRoomList();
  redraw();
  updatePreview();
  setStatus("Click room corners in order. Use Finish Polygon when done.");
}

function uniqueRoomName(base) {
  const names = new Set(state.rooms.map((room) => room.name));
  if (!names.has(base)) return base;
  let index = 2;
  while (names.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

function syncRoomForm() {
  const room = activeRoom();
  roomNameInput.value = room ? room.name : "";
  yawInput.value = room?.navigate_pose?.yaw ?? 0;
}

function renderRoomList() {
  roomList.innerHTML = "";
  state.rooms.forEach((room, index) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.className = index === state.activeRoomIndex ? "active" : "";
    button.innerHTML = `<span>${room.name}</span><span>${room.polygon.length} pts</span>`;
    button.addEventListener("click", () => {
      state.activeRoomIndex = index;
      syncRoomForm();
      renderRoomList();
      redraw();
    });
    item.appendChild(button);
    roomList.appendChild(item);
  });
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / state.scale,
    y: (event.clientY - rect.top) / state.scale,
  };
}

function handleCanvasClick(event) {
  const room = activeRoom();
  if (!room) {
    setStatus("Create or select a room first.");
    return;
  }

  const point = canvasPoint(event);
  if (state.mode === "pose") {
    room.navigate_pose = {
      x: point.x,
      y: point.y,
      yaw: parseFloat(yawInput.value || "0"),
    };
    state.mode = "polygon";
    setStatus(`Navigation pose set for ${room.name}.`);
  } else {
    room.polygon.push(point);
    setStatus(`${room.name}: ${room.polygon.length} polygon point(s).`);
  }
  renderRoomList();
  redraw();
  updatePreview();
}

function finishRoom() {
  const room = activeRoom();
  if (!room) return;
  if (room.polygon.length < 3) {
    setStatus("A room polygon needs at least three points.");
    return;
  }
  setStatus(`${room.name} polygon finished. Create another room or save YAML.`);
}

function undoPoint() {
  const room = activeRoom();
  if (!room) return;
  room.polygon.pop();
  renderRoomList();
  redraw();
  updatePreview();
}

function deleteRoom() {
  if (state.activeRoomIndex < 0) return;
  state.rooms.splice(state.activeRoomIndex, 1);
  state.activeRoomIndex = Math.min(state.activeRoomIndex, state.rooms.length - 1);
  syncRoomForm();
  renderRoomList();
  redraw();
  updatePreview();
}

function setPoseMode() {
  const room = activeRoom();
  if (!room) return;
  state.mode = "pose";
  setStatus(`Click the navigation target for ${room.name}.`);
}

function updateRoomName() {
  const room = activeRoom();
  if (!room) return;
  room.name = roomNameInput.value.trim() || room.name;
  renderRoomList();
  updatePreview();
}

function updateYaw() {
  const room = activeRoom();
  if (!room || !room.navigate_pose) return;
  room.navigate_pose.yaw = parseFloat(yawInput.value || "0");
  redraw();
  updatePreview();
}

function redraw() {
  if (!state.image) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(state.scale, state.scale);
  ctx.drawImage(state.image, 0, 0);

  state.rooms.forEach((room, index) => {
    drawRoom(room, colors[index % colors.length], index === state.activeRoomIndex);
  });

  ctx.restore();
}

function drawRoom(room, color, active) {
  ctx.lineWidth = active ? 3 / state.scale : 2 / state.scale;
  ctx.strokeStyle = color;
  ctx.fillStyle = hexToRgba(color, 0.18);

  if (room.polygon.length) {
    ctx.beginPath();
    ctx.moveTo(room.polygon[0].x, room.polygon[0].y);
    for (const point of room.polygon.slice(1)) {
      ctx.lineTo(point.x, point.y);
    }
    if (room.polygon.length >= 3) ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = color;
  for (const point of room.polygon) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 4 / state.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  const label = centroid(room.polygon);
  if (label) {
    ctx.font = `${14 / state.scale}px sans-serif`;
    ctx.fillText(room.name, label.x + 6 / state.scale, label.y - 6 / state.scale);
  }

  if (room.navigate_pose) {
    drawPose(room.navigate_pose, color);
  }
}

function drawPose(pose, color) {
  const length = 22 / state.scale;
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(-pose.yaw);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3 / state.scale;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(length, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(length, 0);
  ctx.lineTo(length - 7 / state.scale, -5 / state.scale);
  ctx.lineTo(length - 7 / state.scale, 5 / state.scale);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function centroid(points) {
  if (!points.length) return null;
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

function hexToRgba(hex, alpha) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function saveYaml() {
  if (!state.map) return;
  const response = await fetch(`/api/map/${encodeURIComponent(state.map.map_name)}/rooms`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({rooms: state.rooms}),
  });
  const data = await response.json();
  yamlPreview.value = data.yaml;
  setStatus(`Saved ${data.path}`);
}

async function updatePreview() {
  if (!state.map) return;
  const response = await fetch(`/api/map/${encodeURIComponent(state.map.map_name)}/rooms?dry_run=1`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({rooms: state.rooms}),
  });
  const data = await response.json();
  yamlPreview.value = data.yaml;
}

mapSelect.addEventListener("change", () => loadMap(mapSelect.value));
canvas.addEventListener("click", handleCanvasClick);
document.getElementById("newRoomButton").addEventListener("click", newRoom);
document.getElementById("finishRoomButton").addEventListener("click", finishRoom);
document.getElementById("setPoseButton").addEventListener("click", setPoseMode);
document.getElementById("undoPointButton").addEventListener("click", undoPoint);
document.getElementById("deleteRoomButton").addEventListener("click", deleteRoom);
document.getElementById("fitButton").addEventListener("click", () => {
  fitCanvas();
  redraw();
});
document.getElementById("saveButton").addEventListener("click", saveYaml);
roomNameInput.addEventListener("change", updateRoomName);
yawInput.addEventListener("change", updateYaw);
window.addEventListener("resize", () => {
  fitCanvas();
  redraw();
});

loadMaps();
