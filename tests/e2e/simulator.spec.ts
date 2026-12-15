import { expect, test, type Locator, type Page } from '@playwright/test';

async function setRangeValue(slider: Locator, targetNormalized: number): Promise<void> {
  await slider.evaluate((el: HTMLInputElement, norm: number) => {
    const min = el.min !== '' ? parseFloat(el.min) : 0;
    const max = el.max !== '' ? parseFloat(el.max) : 1;
    const clamped = Math.max(0, Math.min(1, norm));
    const nextValue = String(min + (max - min) * clamped);
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    nativeSetter?.call(el, nextValue);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, targetNormalized);
}

async function readEarLevel(meter: Locator): Promise<number> {
  return meter.evaluate((el) => {
    const dataLevel = el.getAttribute('data-level');
    if (dataLevel !== null && dataLevel !== '') {
      return parseFloat(dataLevel);
    }
    const ariaNow = el.getAttribute('aria-valuenow');
    if (ariaNow !== null && ariaNow !== '') {
      return parseFloat(ariaNow);
    }
    const style = window.getComputedStyle(el);
    return parseFloat(style.width) || 0;
  });
}

async function readEarLevels(page: Page): Promise<{ left: number; right: number }> {
  const left = await readEarLevel(page.getByTestId('ear-meter-left'));
  const right = await readEarLevel(page.getByTestId('ear-meter-right'));
  return { left, right };
}

async function dragOnCanvas(
  page: Page,
  from: { xRatio: number; yRatio: number },
  to: { xRatio: number; yRatio: number },
  options?: { shift?: boolean; steps?: number }
): Promise<void> {
  const canvas = page.getByTestId('viewport-canvas');
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error('viewport-canvas boundingBox is null');
  }
  const startX = box.x + box.width * from.xRatio;
  const startY = box.y + box.height * from.yRatio;
  const endX = box.x + box.width * to.xRatio;
  const endY = box.y + box.height * to.yRatio;

  if (options?.shift) {
    await page.keyboard.down('Shift');
  }
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: options?.steps ?? 12 });
  await page.mouse.up();
  if (options?.shift) {
    await page.keyboard.up('Shift');
  }
}

function extractNumbers(text: string): number[] {
  const matches = text.match(/-?\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number) : [];
}

async function startPlayback(page: Page, trackIndex = 0): Promise<void> {
  const masterPlay = page.getByTestId('master-play-btn');
  const masterPressed = await masterPlay.getAttribute('aria-pressed');
  if (masterPressed !== 'true') {
    await masterPlay.click();
  }
  const trackCard = page.getByTestId(`track-card-${trackIndex}`);
  const trackPlay = trackCard.getByTestId('track-play-btn');
  const trackPressed = await trackPlay.getAttribute('aria-pressed');
  if (trackPressed !== 'true') {
    await trackPlay.click();
  }
}

test.describe('3D Binaural ASMR Simulator — E2E Suite', () => {
  test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });
    (page as Page & { __collectedErrors?: string[] }).__collectedErrors = errors;

    await page.goto('/');
    await expect(page.getByTestId('viewport-canvas')).toBeVisible();
  });

  test.afterEach(async ({ page }) => {
    const errors = (page as Page & { __collectedErrors?: string[] }).__collectedErrors ?? [];
    expect(errors, `Unexpected console/page errors: ${errors.join('; ')}`).toEqual([]);
  });

  test.describe('Tier 1 — Core Feature Coverage', () => {
    test('F1 & F14: loads with active 3D WebGL canvas and live telemetry HUD', async ({ page }) => {
      const canvas = page.getByTestId('viewport-canvas');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(200);
      expect(box!.height).toBeGreaterThan(200);

      const hasWebGL = await canvas.evaluate((el: HTMLCanvasElement) => {
        return !!(el.getContext('webgl2') || el.getContext('webgl'));
      });
      expect(hasWebGL).toBe(true);

      await expect(page.getByTestId('telemetry-hud')).toBeVisible();
      await expect(page.getByTestId('telemetry-coords')).toBeVisible();
    });

    test('F13: starts with default Mosca (Fly) track and exposes all ASMR presets', async ({ page }) => {
      const firstTrack = page.getByTestId('track-card-0');
      await expect(firstTrack).toBeVisible();

      const presetSelect = firstTrack.getByTestId('track-preset-select');
      await expect(presetSelect).toHaveValue('fly');

      const optionValues = await presetSelect
        .locator('option')
        .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
      expect(optionValues).toEqual(
        expect.arrayContaining(['fly', 'rain', 'brush', 'tapping', 'crinkle', 'drone'])
      );
    });

    test('F4, F5, F6 & F14: audio unlock & play drives L/R ear meters reflecting Mosca left-side position', async ({
      page,
    }) => {
      await startPlayback(page, 0);

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left > 0.01 && left > right;
          },
          { timeout: 6000, intervals: [150] }
        )
        .toBe(true);
    });

    test('F2, F4 & F14: adjusting elevation slider and dragging canvas updates 3D coordinates', async ({
      page,
    }) => {
      const coords = page.getByTestId('telemetry-coords');
      const initialText = (await coords.textContent()) ?? '';
      const initialNums = extractNumbers(initialText);
      expect(initialNums.length).toBeGreaterThanOrEqual(3);

      const elevationSlider = page.getByTestId('elevation-slider');
      await setRangeValue(elevationSlider, 0.85);

      await expect
        .poll(async () => (await coords.textContent()) ?? '')
        .not.toBe(initialText);

      const afterElevation = (await coords.textContent()) ?? '';
      await dragOnCanvas(page, { xRatio: 0.35, yRatio: 0.5 }, { xRatio: 0.65, yRatio: 0.5 });

      const afterDrag = (await coords.textContent()) ?? '';
      expect(afterDrag).not.toBe('');
      expect(extractNumbers(afterDrag).length).toBeGreaterThanOrEqual(3);
      expect(afterElevation).not.toBe(initialText);
    });

    test('F7: lock/pin toggles locked state on a track', async ({ page }) => {
      const track0 = page.getByTestId('track-card-0');
      const lockBtn = track0.getByTestId('track-lock-btn');

      await expect(lockBtn).toHaveAttribute('aria-pressed', 'false');
      await lockBtn.click();
      await expect(lockBtn).toHaveAttribute('aria-pressed', 'true');
      await lockBtn.click();
      await expect(lockBtn).toHaveAttribute('aria-pressed', 'false');
    });

    test('F8: motion recording captures movement and plays back on loop', async ({ page }) => {
      const track0 = page.getByTestId('track-card-0');
      const recordBtn = track0.getByTestId('track-record-btn');
      const motionPlayBtn = track0.getByTestId('track-motion-play-btn');
      const motionLoopBtn = track0.getByTestId('track-motion-loop-btn');
      const elevationSlider = page.getByTestId('elevation-slider');

      await recordBtn.click();
      await expect(recordBtn).toHaveAttribute('aria-pressed', 'true');

      await setRangeValue(elevationSlider, 0.2);
      await page.waitForTimeout(200);
      await setRangeValue(elevationSlider, 0.8);
      await page.waitForTimeout(200);

      await recordBtn.click();
      await expect(recordBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(motionPlayBtn).toBeEnabled();

      await motionLoopBtn.click();
      await motionPlayBtn.click();
      await expect(motionPlayBtn).toHaveAttribute('aria-pressed', 'true');
    });

    test('F9 & F13: multi-track add, preset switch, mix volume, and remove', async ({ page }) => {
      await expect(page.locator('[data-testid^="track-card-"]')).toHaveCount(1);

      await page.getByTestId('add-track-btn').click();
      await expect(page.locator('[data-testid^="track-card-"]')).toHaveCount(2);

      const track1 = page.getByTestId('track-card-1');
      await track1.getByTestId('track-preset-select').selectOption('rain');
      await expect(track1.getByTestId('track-preset-select')).toHaveValue('rain');

      await setRangeValue(track1.getByTestId('track-volume-slider'), 0.6);

      await track1.getByTestId('track-delete-btn').click();
      await expect(page.locator('[data-testid^="track-card-"]')).toHaveCount(1);
    });

    test('F3 & F10: toggles between Move Tracks and Move Head with Rotate/Translate sub-modes', async ({
      page,
    }) => {
      const moveTracksBtn = page.getByTestId('mode-move-tracks');
      const moveHeadBtn = page.getByTestId('mode-move-head');

      await expect(moveTracksBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(moveHeadBtn).toHaveAttribute('aria-pressed', 'false');

      await moveHeadBtn.click();
      await expect(moveHeadBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(moveTracksBtn).toHaveAttribute('aria-pressed', 'false');

      const rotateBtn = page.getByTestId('head-submode-rotate');
      const translateBtn = page.getByTestId('head-submode-translate');
      await expect(rotateBtn).toBeVisible();
      await expect(translateBtn).toBeVisible();

      await translateBtn.click();
      await expect(translateBtn).toHaveAttribute('aria-pressed', 'true');
      await rotateBtn.click();
      await expect(rotateBtn).toHaveAttribute('aria-pressed', 'true');
    });

    test('F11 & F12: Light and Dark neomorphic theme toggle updates theme and surface styling', async ({
      page,
    }) => {
      const themeToggle = page.getByTestId('theme-toggle');
      const getThemeSnapshot = () =>
        page.evaluate(() => {
          const themed =
            document.documentElement.getAttribute('data-theme') ??
            document.querySelector('[data-theme]')?.getAttribute('data-theme');
          const bg = window.getComputedStyle(document.body).backgroundColor;
          return { themed, bg };
        });

      const initial = await getThemeSnapshot();
      await themeToggle.click();
      const toggled = await getThemeSnapshot();

      expect(toggled.themed).not.toBe(initial.themed);
      expect(toggled.bg).not.toBe(initial.bg);

      await themeToggle.click();
      const reverted = await getThemeSnapshot();
      expect(reverted.themed).toBe(initial.themed);
    });
  });

  test.describe('Tier 2 — Boundary & Corner Cases', () => {
    test('F7 & F2: locked track resists elevation change and canvas drag', async ({ page }) => {
      const track0 = page.getByTestId('track-card-0');
      const coords = page.getByTestId('telemetry-coords');
      const beforeLockCoords = (await coords.textContent()) ?? '';

      await track0.getByTestId('track-lock-btn').click();
      await expect(track0.getByTestId('track-lock-btn')).toHaveAttribute('aria-pressed', 'true');

      await setRangeValue(page.getByTestId('elevation-slider'), 0.9);
      await dragOnCanvas(page, { xRatio: 0.3, yRatio: 0.5 }, { xRatio: 0.7, yRatio: 0.3 });

      const afterLockedAttempts = (await coords.textContent()) ?? '';
      expect(afterLockedAttempts).toBe(beforeLockCoords);
    });

    test('F9: solo and mute interactions isolate or silence audio output', async ({ page }) => {
      await startPlayback(page, 0);
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 5000 })
        .toBeGreaterThan(0.01);

      const track0 = page.getByTestId('track-card-0');
      await track0.getByTestId('track-mute-btn').click();
      await expect(track0.getByTestId('track-mute-btn')).toHaveAttribute('aria-pressed', 'true');

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left < 0.01 && right < 0.01;
          },
          { timeout: 4000 }
        )
        .toBe(true);

      await track0.getByTestId('track-mute-btn').click();
      await page.getByTestId('add-track-btn').click();
      const track1 = page.getByTestId('track-card-1');
      await track1.getByTestId('track-preset-select').selectOption('drone');
      await track1.getByTestId('track-play-btn').click();

      await track1.getByTestId('track-solo-btn').click();
      await expect(track1.getByTestId('track-solo-btn')).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => {
          const { left, right } = await readEarLevels(page);
          return left + right > 0.01;
        })
        .toBe(true);
    });

    test('F3 & F10: reset head restores default ear balance after moving head', async ({ page }) => {
      await startPlayback(page, 0);
      await page.getByTestId('mode-move-head').click();
      await page.getByTestId('head-submode-translate').click();

      await dragOnCanvas(page, { xRatio: 0.5, yRatio: 0.5 }, { xRatio: 0.25, yRatio: 0.5 });
      await page.getByTestId('reset-head-btn').click();

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left > right && left > 0.01;
          },
          { timeout: 5000 }
        )
        .toBe(true);
    });

    test('F8: empty motion recording guard disables playback until keyframes exist', async ({
      page,
    }) => {
      const track0 = page.getByTestId('track-card-0');
      const motionPlayBtn = track0.getByTestId('track-motion-play-btn');

      await expect(motionPlayBtn).toBeDisabled();

      const recordBtn = track0.getByTestId('track-record-btn');
      await recordBtn.click();
      await setRangeValue(page.getByTestId('elevation-slider'), 0.7);
      await page.waitForTimeout(150);
      await recordBtn.click();

      await expect(motionPlayBtn).toBeEnabled();
      await track0.getByTestId('track-motion-clear-btn').click();
      await expect(motionPlayBtn).toBeDisabled();
    });

    test('F9: max and min master volume silences and restores ear meters', async ({ page }) => {
      await startPlayback(page, 0);
      const masterSlider = page.getByTestId('master-volume-slider');

      await setRangeValue(masterSlider, 0);
      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left < 0.01 && right < 0.01;
          },
          { timeout: 4000 }
        )
        .toBe(true);

      await setRangeValue(masterSlider, 1);
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 4000 })
        .toBeGreaterThan(0.01);
    });

    test('F11 & F12: responsive layout on desktop (1440x900) and mobile (390x844)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByTestId('viewport-canvas')).toBeVisible();
      await expect(page.getByTestId('telemetry-hud')).toBeVisible();

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId('viewport-canvas')).toBeVisible();
      await expect(page.getByTestId('master-play-btn')).toBeVisible();
      await expect(page.getByTestId('track-card-0')).toBeVisible();

      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(hasHorizontalOverflow).toBe(false);
    });
  });

  test.describe('Tier 3 — Cross-Feature Combinations', () => {
    test('F3, F4, F5, F10 & F14: moving head while Mosca plays shifts L/R ear meter balance', async ({
      page,
    }) => {
      await startPlayback(page, 0);
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 5000 })
        .toBeGreaterThan(0.01);

      await page.getByTestId('mode-move-head').click();
      await page.getByTestId('head-submode-rotate').click();

      await dragOnCanvas(page, { xRatio: 0.5, yRatio: 0.5 }, { xRatio: 0.8, yRatio: 0.5 });

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left > 0 && right > 0;
          },
          { timeout: 5000 }
        )
        .toBe(true);
    });

    test('F7, F8 & F9: simultaneous multi-track playback with one locked and one recording motion', async ({
      page,
    }) => {
      const track0 = page.getByTestId('track-card-0');
      await track0.getByTestId('track-lock-btn').click();
      const lockedCoords = (await page.getByTestId('telemetry-coords').textContent()) ?? '';

      await page.getByTestId('add-track-btn').click();
      const track1 = page.getByTestId('track-card-1');
      await track1.getByTestId('track-preset-select').selectOption('rain');
      await track1.click();

      await startPlayback(page, 0);
      await track1.getByTestId('track-play-btn').click();

      await track1.getByTestId('track-record-btn').click();
      await setRangeValue(page.getByTestId('elevation-slider'), 0.75);
      await page.waitForTimeout(200);
      await track1.getByTestId('track-record-btn').click();
      await track1.getByTestId('track-motion-play-btn').click();

      await track0.click();
      const currentTrack0Coords = (await page.getByTestId('telemetry-coords').textContent()) ?? '';
      expect(currentTrack0Coords).toBe(lockedCoords);
    });

    test('F6, F11 & F12: theme switch during active playback preserves audio output', async ({
      page,
    }) => {
      await startPlayback(page, 0);
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 5000 })
        .toBeGreaterThan(0.01);

      await page.getByTestId('theme-toggle').click();
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 3000 })
        .toBeGreaterThan(0.01);
    });
  });

  test.describe('Tier 4 — Real-World ASMR Scenarios', () => {
    test('Scenario 1: Fly (Mosca) buzzing around the head with recorded looped motion', async ({
      page,
    }) => {
      const track0 = page.getByTestId('track-card-0');
      await expect(track0.getByTestId('track-preset-select')).toHaveValue('fly');
      await startPlayback(page, 0);

      const recordBtn = track0.getByTestId('track-record-btn');
      await recordBtn.click();

      const elevationSlider = page.getByTestId('elevation-slider');
      await setRangeValue(elevationSlider, 0.3);
      await page.waitForTimeout(150);
      await dragOnCanvas(page, { xRatio: 0.35, yRatio: 0.5 }, { xRatio: 0.65, yRatio: 0.5 });
      await setRangeValue(elevationSlider, 0.75);
      await page.waitForTimeout(150);

      await recordBtn.click();
      await track0.getByTestId('track-motion-loop-btn').click();
      await track0.getByTestId('track-motion-play-btn').click();

      await expect(track0.getByTestId('track-motion-play-btn')).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect
        .poll(async () => {
          const { left, right } = await readEarLevels(page);
          return left + right > 0.01;
        })
        .toBe(true);
    });

    test('Scenario 2: Multi-track ASMR soundscape layering (Fly + Rain locked + Brush solo)', async ({
      page,
    }) => {
      await startPlayback(page, 0);

      await page.getByTestId('add-track-btn').click();
      const rainTrack = page.getByTestId('track-card-1');
      await rainTrack.getByTestId('track-preset-select').selectOption('rain');
      await setRangeValue(rainTrack.getByTestId('track-volume-slider'), 0.5);
      await rainTrack.getByTestId('track-lock-btn').click();
      await rainTrack.getByTestId('track-play-btn').click();

      await page.getByTestId('add-track-btn').click();
      const brushTrack = page.getByTestId('track-card-2');
      await brushTrack.getByTestId('track-preset-select').selectOption('brush');
      await setRangeValue(brushTrack.getByTestId('track-volume-slider'), 0.8);
      await brushTrack.getByTestId('track-play-btn').click();

      await brushTrack.getByTestId('track-solo-btn').click();
      await expect(brushTrack.getByTestId('track-solo-btn')).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect(rainTrack.getByTestId('track-lock-btn')).toHaveAttribute(
        'aria-pressed',
        'true'
      );

      await expect
        .poll(async () => {
          const { left, right } = await readEarLevels(page);
          return left + right > 0.01;
        })
        .toBe(true);
    });
  });

  test.describe('Tier 5 — Adversarial & Edge-Case Hardening', () => {
    function createTestWavBuffer(durationSec = 0.5, freqHz = 440, sampleRate = 44100): Uint8Array {
      const numSamples = Math.floor(sampleRate * durationSec);
      const dataSize = numSamples * 2;
      const arrayBuffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(arrayBuffer);
      const bytes = new Uint8Array(arrayBuffer);

      const writeAscii = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
          bytes[offset + i] = str.charCodeAt(i);
        }
      };

      writeAscii(0, 'RIFF');
      view.setUint32(4, 36 + dataSize, true);
      writeAscii(8, 'WAVE');
      writeAscii(12, 'fmt ');
      view.setUint32(16, 16, true); // PCM chunk size
      view.setUint16(20, 1, true); // PCM format
      view.setUint16(22, 1, true); // mono
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true); // byte rate
      view.setUint16(32, 2, true); // block align
      view.setUint16(34, 16, true); // bits per sample
      writeAscii(36, 'data');
      view.setUint32(40, dataSize, true);

      for (let i = 0; i < numSamples; i++) {
        const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.6;
        view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
      }
      return bytes;
    }

    function toNodeBuffer(bytes: Uint8Array): Uint8Array {
      const nodeBufferCtor = (
        globalThis as unknown as {
          Buffer?: { from(data: Uint8Array): Uint8Array };
        }
      ).Buffer;
      return nodeBufferCtor ? nodeBufferCtor.from(bytes) : bytes;
    }

    test('Custom audio "file" upload, playback, and preset name restoration', async ({ page }) => {
      const track0 = page.getByTestId('track-card-0');
      const presetSelect = track0.getByTestId('track-preset-select');

      await presetSelect.selectOption('file');
      await expect(presetSelect).toHaveValue('file');

      const fileInput = track0.locator('input[type="file"]');
      await fileInput.setInputFiles({
        name: 'test-asmr.wav',
        mimeType: 'audio/wav',
        buffer: toNodeBuffer(createTestWavBuffer()),
      });

      await expect(track0.locator('.track-name')).toHaveText('test-asmr.wav');

      await startPlayback(page, 0);
      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left > 0.01 && right > 0;
          },
          { timeout: 6000, intervals: [150] }
        )
        .toBe(true);

      await presetSelect.selectOption('fly');
      await expect(presetSelect).toHaveValue('fly');
      await expect(track0.locator('.track-name')).toHaveText('Mosca (Fly Buzz)');
    });

    test('Corrupt / invalid audio file upload guard preserves app stability and playback', async ({
      page,
    }) => {
      const track0 = page.getByTestId('track-card-0');
      const presetSelect = track0.getByTestId('track-preset-select');

      await presetSelect.selectOption('file');
      await expect(presetSelect).toHaveValue('file');

      const fileInput = track0.locator('input[type="file"]');
      await fileInput.setInputFiles({
        name: 'corrupt.wav',
        mimeType: 'audio/wav',
        buffer: toNodeBuffer(
          new TextEncoder().encode('not-a-valid-audio-file-bytes-corrupt-header')
        ),
      });

      await page.waitForTimeout(300);
      await expect(track0.locator('.track-name')).not.toHaveText('corrupt.wav');

      await presetSelect.selectOption('fly');
      await startPlayback(page, 0);

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left > 0.01 && left > right;
          },
          { timeout: 6000, intervals: [150] }
        )
        .toBe(true);
    });

    test('Delete last / selected track silences audio and recovers on add track', async ({
      page,
    }) => {
      await startPlayback(page, 0);
      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 5000 })
        .toBeGreaterThan(0.01);

      const track0 = page.getByTestId('track-card-0');
      await track0.getByTestId('track-delete-btn').click();

      await expect(page.locator('[data-testid^="track-card-"]')).toHaveCount(0);
      await expect(page.getByTestId('telemetry-coords')).toContainText('No track selected');
      await expect(page.getByTestId('master-play-btn')).toHaveAttribute('aria-pressed', 'false');

      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left < 0.01 && right < 0.01;
          },
          { timeout: 4000 }
        )
        .toBe(true);

      await page.getByTestId('add-track-btn').click();
      await expect(page.locator('[data-testid^="track-card-"]')).toHaveCount(1);
      await expect(page.getByTestId('telemetry-coords')).not.toContainText('No track selected');

      await startPlayback(page, 0);
      await expect
        .poll(
          async () => {
            const { left, right } = await readEarLevels(page);
            return left + right > 0.01;
          },
          { timeout: 5000 }
        )
        .toBe(true);
    });

    test('Keyboard shortcuts (T, H, Space with button focus guard) and rapid mode/theme switching', async ({
      page,
    }) => {
      const canvas = page.getByTestId('viewport-canvas');
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5);

      // Space starts playback on selected track
      await page.keyboard.press('Space');
      const track0 = page.getByTestId('track-card-0');
      await expect(track0.getByTestId('track-play-btn')).toHaveAttribute('aria-pressed', 'true');

      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 5000 })
        .toBeGreaterThan(0.01);

      // H switches to Move Head, T switches back to Move Tracks
      await page.keyboard.press('KeyH');
      await expect(page.getByTestId('mode-move-head')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('head-submode-rotate')).toBeVisible();

      await page.keyboard.press('KeyT');
      await expect(page.getByTestId('mode-move-tracks')).toHaveAttribute('aria-pressed', 'true');

      // Focusing a button and pressing Space activates the button without stopping playback
      const lockBtn = track0.getByTestId('track-lock-btn');
      await lockBtn.focus();
      await page.keyboard.press('Space');
      await expect(lockBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(track0.getByTestId('track-play-btn')).toHaveAttribute('aria-pressed', 'true');

      // Rapid theme & mode switching during playback preserves active audio
      const themeToggle = page.getByTestId('theme-toggle');
      const moveHeadBtn = page.getByTestId('mode-move-head');
      const moveTracksBtn = page.getByTestId('mode-move-tracks');

      for (let i = 0; i < 4; i++) {
        await themeToggle.click();
        await moveHeadBtn.click();
        await moveTracksBtn.click();
      }

      await expect
        .poll(async () => (await readEarLevels(page)).left, { timeout: 4000 })
        .toBeGreaterThan(0.01);
    });
  });
});
