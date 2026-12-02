const radians = Math.PI / 180;

export function drawFlatRelief(context, image, projection, width, filter, opacity) {
  const worldWidth = 2 * Math.PI * projection.scale();
  const [greenwich, equator] = projection([0, 0]);
  const west = greenwich - worldWidth / 2;
  const north = equator - worldWidth / 4;

  context.save();
  context.filter = filter;
  context.globalAlpha = opacity;
  for (let x = west + Math.floor(-west / worldWidth) * worldWidth; x < width; x += worldWidth) {
    context.drawImage(image, x, north, worldWidth, worldWidth / 2);
  }
  context.restore();
}

export function makeGlobeRelief(image) {
  const source = document.createElement("canvas");
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const sourceContext = source.getContext("2d");
  sourceContext.drawImage(image, 0, 0);
  const pixels = sourceContext.getImageData(0, 0, source.width, source.height).data;

  const size = 320;
  const surface = document.createElement("canvas");
  surface.width = surface.height = size;
  const textureContext = surface.getContext("2d");
  const texture = textureContext.createImageData(size, size);
  const rays = new Float32Array(texture.data.length);

  for (let row = 0; row < size; row++) {
    const north = 1 - (row + 0.5) * 2 / size;
    for (let col = 0; col < size; col++) {
      const east = (col + 0.5) * 2 / size - 1;
      const offset = 4 * (row * size + col);
      const distance = east * east + north * north;
      if (distance >= 1) {
        rays[offset + 2] = -1;
        continue;
      }

      const depth = Math.sqrt(1 - distance);
      rays[offset] = east;
      rays[offset + 1] = north;
      rays[offset + 2] = depth;
      rays[offset + 3] = 0.48 + 0.52 * Math.max(0, -0.34 * east + 0.46 * north + 0.82 * depth);
      texture.data[offset + 3] = 255;
    }
  }

  return (context, [longitude, latitude], [centerX, centerY], radius) => {
    const sine = Math.sin(latitude * radians);
    const cosine = Math.cos(latitude * radians);
    const rotation = longitude / 360;

    // Transform each visible point from the orthographic disk to the relief's lon/lat grid.
    for (let offset = 0; offset < rays.length; offset += 4) {
      const depth = rays[offset + 2];
      if (depth < 0) continue;

      const east = rays[offset];
      const north = rays[offset + 1];
      const light = rays[offset + 3];
      const longitude = rotation + 0.5 + Math.atan2(east, depth * cosine - north * sine) / (2 * Math.PI);
      const latitude = 0.5 - Math.asin(north * cosine + depth * sine) / Math.PI;
      const x = Math.floor((longitude - Math.floor(longitude)) * source.width);
      const y = Math.min(source.height - 1, Math.floor(latitude * source.height));
      const sample = 4 * (y * source.width + x);
      const rim = (1 - depth) ** 5;

      texture.data[offset] = pixels[sample] * light + 26 * rim;
      texture.data[offset + 1] = pixels[sample + 1] * light + 53 * rim;
      texture.data[offset + 2] = pixels[sample + 2] * light + 69 * rim;
    }

    textureContext.putImageData(texture, 0, 0);
    context.drawImage(surface, centerX - radius, centerY - radius, radius * 2, radius * 2);
  };
}
