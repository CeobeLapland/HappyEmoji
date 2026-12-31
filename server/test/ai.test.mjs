import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const tempDir = mkdtempSync(path.join(tmpdir(), 'happyemoji-ai-test-'))
process.env.DATA_DIR = tempDir
process.env.AI_PROVIDER = 'mock'
process.env.AI_API_KEY = ''
process.env.AI_MODEL = ''
process.env.COMFYUI_CHECKPOINT = ''
process.env.COMFYUI_WORKFLOW = ''
process.env.COMFYUI_WORKFLOW_EDIT = ''
process.env.ARK_API_KEY = ''
process.env.ARK_MODEL = 'doubao-seedream-5-0-flash-260915'
process.env.ARK_MODEL_OPTIONS = 'doubao-seedream-5-0-pro-260628,doubao-seedream-5-5-261028'
process.env.ARK_MODEL_EDIT = ''
process.env.ARK_SIZE = ''

const { encodePng } = await import('../dist/ai/png.js')
const { MockProvider } = await import('../dist/ai/mock.js')
const { ComfyUiProvider, applyWorkflow, applyEditWorkflow } = await import('../dist/ai/comfyui.js')
const { OpenAiCompatProvider } = await import('../dist/ai/openai.js')
const { SiliconFlowProvider } = await import('../dist/ai/siliconflow.js')
const { ArkProvider } = await import('../dist/ai/ark.js')
const { aiModelOptions, getAiProvider, isAiProviderConfigured, listAiProviders, resolveCaptionProviderId } = await import(
  '../dist/ai/index.js'
)
const { AiError } = await import('../dist/ai/types.js')
const { buildCaptionMessages, parseCaptionContent } = await import('../dist/ai/caption.js')

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function makePng() {
  const size = 8
  const rgba = new Uint8Array(size * size * 4)
  rgba.fill(255)
  return encodePng(size, size, rgba)
}

function readBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  })
}

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, url: `http://127.0.0.1:${address.port}` })
    })
  })
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()))
}

test('Mock Provider 生成多张 PNG 占位表情', async () => {
  const provider = new MockProvider()
  const result = await provider.generate({ prompt: '摸鱼的猫', negative: '', count: 3, size: 256, seed: 7 })
  assert.equal(result.seed, 7)
  assert.equal(result.model, 'mock-sticker-v1')
  assert.equal(result.images.length, 3)
  for (const image of result.images) {
    assert.equal(image.mime, 'image/png')
    assert.deepEqual([...image.data.subarray(0, 8)], PNG_SIGNATURE)
  }
  assert.notDeepEqual(result.images[0].data, result.images[1].data)
})

test('applyWorkflow 替换提示词、尺寸、批量与种子（兼容 FluxGuidance 中间节点）', () => {
  const workflow = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux.safetensors' } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: 'old', clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: 'old-neg', clip: ['1', 1] } },
    '4': { class_type: 'FluxGuidance', inputs: { guidance: 3.5, conditioning: ['2', 0] } },
    '5': { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '6': {
      class_type: 'KSampler',
      inputs: {
        seed: 1,
        steps: 20,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1,
        model: ['1', 0],
        positive: ['4', 0],
        negative: ['3', 0],
        latent_image: ['5', 0]
      }
    },
    '7': { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['1', 2] } },
    '8': { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['7', 0] } }
  }
  const patched = applyWorkflow(workflow, {
    prompt: 'a cute cat sticker',
    negative: 'blurry',
    count: 3,
    size: 768,
    seed: 42,
    checkpoint: 'other.safetensors'
  })
  assert.equal(patched['1'].inputs.ckpt_name, 'other.safetensors')
  assert.equal(patched['2'].inputs.text, 'a cute cat sticker')
  assert.equal(patched['3'].inputs.text, 'blurry')
  assert.equal(patched['5'].inputs.width, 768)
  assert.equal(patched['5'].inputs.height, 768)
  assert.equal(patched['5'].inputs.batch_size, 3)
  assert.equal(patched['6'].inputs.seed, 42)
  assert.equal(patched['8'].inputs.filename_prefix, 'happyemoji')
  // 不修改传入的原工作流
  assert.equal(workflow['2'].inputs.text, 'old')
  assert.equal(workflow['5'].inputs.batch_size, 1)
})

test('Mock Provider 支持参考图改图', async () => {
  const provider = new MockProvider()
  const result = await provider.edit({
    prompt: '改成震惊',
    negative: '',
    count: 2,
    size: 256,
    seed: 11,
    images: [{ data: makePng(), mime: 'image/png' }]
  })
  assert.equal(result.images.length, 2)
  assert.equal(result.seed, 11)
  for (const image of result.images) {
    assert.deepEqual([...image.data.subarray(0, 8)], PNG_SIGNATURE)
  }
})

function editWorkflowFixture() {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors', type: 'qwen_image', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    '4': { class_type: 'LoadImage', inputs: { image: 'reference_1.png' } },
    '5': { class_type: 'LoadImage', inputs: { image: 'reference_2.png' } },
    '6': {
      class_type: 'TextEncodeQwenImage21',
      inputs: {
        clip: ['2', 0],
        'images.image_1': ['4', 0],
        'images.image_2': ['5', 0],
        vae: ['3', 0],
        prompt: 'old',
        negative_prompt: '',
        resolution: 1024
      }
    },
    '7': { class_type: 'EmptyLatentImage', inputs: { width: 768, height: 768, batch_size: 1 } },
    '8': {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        positive: ['6', 0],
        negative: ['6', 1],
        latent_image: ['7', 0],
        seed: 1,
        steps: 25,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1
      }
    },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    '10': { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['9', 0] } }
  }
}

test('applyEditWorkflow 填充参考图并裁剪多余 LoadImage', () => {
  const workflow = editWorkflowFixture()
  const two = applyEditWorkflow(workflow, {
    uploadedImages: ['a.png', 'b.png'],
    prompt: '把图2角色放进图1',
    negative: 'blurry',
    count: 1,
    size: 1024,
    seed: 42
  })
  assert.equal(two['4'].inputs.image, 'a.png')
  assert.equal(two['5'].inputs.image, 'b.png')
  assert.equal(two['6'].inputs.prompt, '把图2角色放进图1')
  assert.equal(two['6'].inputs.negative_prompt, 'blurry')
  assert.deepEqual(two['6'].inputs['images.image_1'], ['4', 0])
  assert.deepEqual(two['6'].inputs['images.image_2'], ['5', 0])
  assert.equal(two['7'].inputs.width, 1024)
  assert.equal(two['8'].inputs.seed, 42)

  const one = applyEditWorkflow(workflow, {
    uploadedImages: ['only.png'],
    prompt: '换表情',
    negative: '',
    count: 2,
    size: 512,
    seed: 7
  })
  assert.equal(one['4'].inputs.image, 'only.png')
  assert.equal(one['5'], undefined)
  assert.deepEqual(one['6'].inputs['images.image_1'], ['4', 0])
  assert.equal('images.image_2' in one['6'].inputs, false)
  assert.equal(one['7'].inputs.batch_size, 2)
  assert.equal(one['8'].inputs.seed, 7)
  // 原工作流不被修改
  assert.equal(workflow['4'].inputs.image, 'reference_1.png')
  assert.ok(workflow['5'])
})

test('applyWorkflow 支持 Qwen-Image 2.1 的 TextEncodeQwenImage21 合并提示词节点', () => {
  const workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors', type: 'qwen_image', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    '4': {
      class_type: 'TextEncodeQwenImage21',
      inputs: { clip: ['2', 0], prompt: 'old', negative_prompt: 'old-neg', resolution: 1024 }
    },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '6': {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        positive: ['4', 0],
        negative: ['4', 1],
        latent_image: ['5', 0],
        seed: 1,
        steps: 25,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1
      }
    },
    '7': { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['3', 0] } },
    '8': { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['7', 0] } }
  }
  const patched = applyWorkflow(workflow, {
    prompt: '一只无语的猫',
    negative: 'blurry',
    count: 2,
    size: 512,
    seed: 99
  })
  assert.equal(patched['4'].inputs.prompt, '一只无语的猫')
  assert.equal(patched['4'].inputs.negative_prompt, 'blurry')
  assert.equal(patched['5'].inputs.width, 512)
  assert.equal(patched['5'].inputs.height, 512)
  assert.equal(patched['5'].inputs.batch_size, 2)
  assert.equal(patched['6'].inputs.seed, 99)
})

test('ComfyUI Provider：自动探测 checkpoint、提交工作流并取回批量图片', async () => {
  const png = makePng()
  const captured = { prompt: null, viewed: [] }
  const { server, url } = await startServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    if (pathname === '/system_stats') {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ system: { comfyui_version: 'test' } }))
      return
    }
    if (pathname === '/object_info/CheckpointLoaderSimple') {
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          CheckpointLoaderSimple: {
            input: { required: { ckpt_name: [['test-model.safetensors', 'other.safetensors']] } }
          }
        })
      )
      return
    }
    if (pathname === '/prompt' && request.method === 'POST') {
      captured.prompt = JSON.parse(await readBody(request)).prompt
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ prompt_id: 'pid-1', number: 1, node_errors: {} }))
      return
    }
    if (pathname === '/history/pid-1') {
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          'pid-1': {
            outputs: {
              '7': {
                images: [
                  { filename: 'out_1.png', subfolder: '', type: 'output' },
                  { filename: 'out_2.png', subfolder: '', type: 'output' }
                ]
              }
            },
            status: { status_str: 'success', completed: true }
          }
        })
      )
      return
    }
    if (pathname === '/view') {
      captured.viewed.push(request.url)
      response.setHeader('Content-Type', 'image/png')
      response.end(png)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })

  try {
    const provider = new ComfyUiProvider({ baseUrl: url, timeoutMs: 5000, pollMs: 20 })
    assert.deepEqual(await provider.probe(), { online: true })

    const result = await provider.generate({
      prompt: 'a cute cat sticker',
      negative: 'blurry',
      count: 2,
      seed: 1234
    })
    assert.equal(result.model, 'test-model.safetensors')
    assert.equal(result.seed, 1234)
    assert.equal(result.images.length, 2)
    assert.deepEqual([...result.images[0].data.subarray(0, 8)], PNG_SIGNATURE)
    assert.equal(captured.viewed.length, 2)

    const workflow = captured.prompt
    assert.equal(workflow['1'].inputs.ckpt_name, 'test-model.safetensors')
    assert.equal(workflow['2'].inputs.text, 'a cute cat sticker')
    assert.equal(workflow['3'].inputs.text, 'blurry')
    // test-model 不是 XL/Flux 类，默认 512
    assert.equal(workflow['4'].inputs.width, 512)
    assert.equal(workflow['4'].inputs.height, 512)
    assert.equal(workflow['4'].inputs.batch_size, 2)
    assert.equal(workflow['5'].inputs.seed, 1234)
    assert.equal(workflow['7'].inputs.filename_prefix, 'happyemoji')
  } finally {
    await closeServer(server)
  }
})

test('ComfyUI Provider：自定义工作流文件与错误提示', async () => {
  const png = makePng()
  const workflowPath = path.join(tempDir, 'workflow.json')
  writeFileSync(
    workflowPath,
    JSON.stringify({
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'flux.safetensors' } },
      '2': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 0] } },
      '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 0] } },
      '4': { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
      '5': {
        class_type: 'KSampler',
        inputs: {
          seed: 1,
          steps: 20,
          cfg: 1,
          sampler_name: 'euler',
          scheduler: 'simple',
          denoise: 1,
          model: ['1', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['4', 0]
        }
      },
      '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
      '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: ['6', 0] } }
    })
  )

  const captured = { prompt: null }
  const { server, url } = await startServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    if (pathname === '/prompt') {
      captured.prompt = JSON.parse(await readBody(request)).prompt
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ prompt_id: 'pid-custom' }))
      return
    }
    if (pathname === '/history/pid-custom') {
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          'pid-custom': {
            outputs: { '7': { images: [{ filename: 'c.png', subfolder: '', type: 'output' }] } },
            status: { status_str: 'success' }
          }
        })
      )
      return
    }
    if (pathname === '/view') {
      response.setHeader('Content-Type', 'image/png')
      response.end(png)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })

  try {
    const provider = new ComfyUiProvider({
      baseUrl: url,
      workflowPath,
      timeoutMs: 5000,
      pollMs: 20
    })
    const result = await provider.generate({
      prompt: 'custom prompt',
      negative: 'bad',
      count: 1,
      size: 768,
      seed: 9
    })
    assert.equal(result.images.length, 1)
    // 自定义工作流没有 CheckpointLoaderSimple，也不应去查 checkpoint 列表
    assert.equal(captured.prompt['1'].inputs.unet_name, 'flux.safetensors')
    assert.equal(captured.prompt['2'].inputs.text, 'custom prompt')
    assert.equal(captured.prompt['3'].inputs.text, 'bad')
    assert.equal(captured.prompt['4'].inputs.width, 768)
    assert.equal(captured.prompt['4'].inputs.batch_size, 1)
    assert.equal(captured.prompt['5'].inputs.seed, 9)
  } finally {
    await closeServer(server)
  }

  // 工作流被 ComfyUI 拒绝时返回明确错误
  const rejectServer = await startServer(async (request, response) => {
    response.statusCode = 400
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation' },
        node_errors: {
          '1': { errors: [{ message: 'Value not in list', details: 'unet_name: flux.safetensors not in []' }] }
        }
      })
    )
  })
  try {
    const provider = new ComfyUiProvider({ baseUrl: rejectServer.url, workflowPath, timeoutMs: 5000, pollMs: 20 })
    await assert.rejects(
      () => provider.generate({ prompt: 'x', negative: '', count: 1 }),
      (error) => error instanceof AiError && error.code === 'COMFYUI_WORKFLOW_ERROR' && /Value not in list/.test(error.message)
    )
  } finally {
    await closeServer(rejectServer.server)
  }
})

test('ComfyUI Provider：参考图上传、工作流填充与裁剪（1 张 / 2 张）', async () => {
  const png = makePng()
  const editWorkflowPath = path.join(tempDir, 'edit-workflow.json')
  writeFileSync(editWorkflowPath, JSON.stringify(editWorkflowFixture()))

  let uploadCount = 0
  let promptCount = 0
  const captured = []
  const { server, url } = await startServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    if (pathname === '/upload/image' && request.method === 'POST') {
      await readBody(request)
      uploadCount += 1
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({ name: `uploaded-${uploadCount}.png`, subfolder: '', type: 'input' })
      )
      return
    }
    if (pathname === '/prompt' && request.method === 'POST') {
      promptCount += 1
      captured.push(JSON.parse(await readBody(request)).prompt)
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ prompt_id: `edit-${promptCount}` }))
      return
    }
    if (pathname.startsWith('/history/edit-')) {
      const id = pathname.split('/').pop()
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          [id]: {
            outputs: { '10': { images: [{ filename: `${id}.png`, subfolder: '', type: 'output' }] } },
            status: { status_str: 'success' }
          }
        })
      )
      return
    }
    if (pathname === '/view') {
      response.setHeader('Content-Type', 'image/png')
      response.end(png)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })

  try {
    const provider = new ComfyUiProvider({
      baseUrl: url,
      editWorkflowPath,
      timeoutMs: 5000,
      pollMs: 20
    })
    assert.equal(provider.capabilities.edit, true)
    assert.equal(new ComfyUiProvider({ editWorkflowPath: '' }).capabilities.edit, false)

    const imageA = { data: png, mime: 'image/png' }
    const imageB = { data: png, mime: 'image/png' }

    // 2 张参考图
    const two = await provider.edit({
      prompt: 'put character from image2 into image1',
      negative: 'blurry',
      count: 1,
      size: 512,
      seed: 42,
      images: [imageA, imageB]
    })
    assert.equal(two.images.length, 1)
    assert.equal(two.seed, 42)
    assert.equal(two.model, 'edit-workflow.json')
    assert.deepEqual([...two.images[0].data.subarray(0, 8)], PNG_SIGNATURE)
    assert.equal(uploadCount, 2)
    assert.equal(captured[0]['4'].inputs.image, 'uploaded-1.png')
    assert.equal(captured[0]['5'].inputs.image, 'uploaded-2.png')
    assert.equal(captured[0]['6'].inputs.prompt, 'put character from image2 into image1')
    assert.equal(captured[0]['6'].inputs.negative_prompt, 'blurry')
    assert.equal(captured[0]['7'].inputs.width, 512)
    assert.equal(captured[0]['8'].inputs.seed, 42)

    // 1 张参考图：第二个 LoadImage 及其连线被裁掉，尺寸自动取工作流默认 768
    const one = await provider.edit({
      prompt: 'change expression',
      negative: '',
      count: 2,
      seed: 7,
      images: [imageA]
    })
    assert.equal(one.images.length, 1)
    assert.equal(uploadCount, 3)
    assert.equal(captured[1]['4'].inputs.image, 'uploaded-3.png')
    assert.equal(captured[1]['5'], undefined)
    assert.equal('images.image_2' in captured[1]['6'].inputs, false)
    assert.equal(captured[1]['7'].inputs.width, 768)
    assert.equal(captured[1]['7'].inputs.batch_size, 2)
    assert.equal(captured[1]['8'].inputs.seed, 7)

    // 超过工作流 LoadImage 数量时拒绝且不再上传
    await assert.rejects(
      () =>
        provider.edit({
          prompt: 'x',
          negative: '',
          count: 1,
          images: [imageA, imageB, imageA]
        }),
      (error) => error instanceof AiError && error.code === 'AI_EDIT_TOO_MANY_IMAGES'
    )
    assert.equal(uploadCount, 3)
  } finally {
    await closeServer(server)
  }

  const noEdit = new ComfyUiProvider({ baseUrl: 'http://127.0.0.1:1', editWorkflowPath: '' })
  await assert.rejects(
    () => noEdit.edit({ prompt: 'x', negative: '', count: 1, images: [{ data: png, mime: 'image/png' }] }),
    (error) => error instanceof AiError && error.code === 'AI_EDIT_UNSUPPORTED'
  )
})

test('ComfyUI Provider：未启动时返回离线错误', async () => {
  const { server, url } = await startServer((_request, response) => response.end(''))
  await closeServer(server)
  const provider = new ComfyUiProvider({ baseUrl: url, timeoutMs: 2000, pollMs: 20 })
  const probe = await provider.probe()
  assert.equal(probe.online, false)
  await assert.rejects(
    () => provider.generate({ prompt: 'x', negative: '', count: 1 }),
    (error) => error instanceof AiError && error.code === 'COMFYUI_OFFLINE'
  )
})

test('OpenAI 兼容 Provider：调用 images/generations 并解析 b64_json', async () => {
  const png = makePng()
  const captured = { body: null, auth: '' }
  const { server, url } = await startServer(async (request, response) => {
    captured.auth = request.headers.authorization ?? ''
    captured.body = JSON.parse(await readBody(request))
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        data: [
          { b64_json: png.toString('base64') },
          { b64_json: png.toString('base64') }
        ]
      })
    )
  })
  try {
    const provider = new OpenAiCompatProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'test-image-model',
      timeoutMs: 5000
    })
    const result = await provider.generate({ prompt: 'cat', negative: '', count: 2, size: 512 })
    assert.equal(result.images.length, 2)
    assert.equal(result.model, 'test-image-model')
    assert.deepEqual([...result.images[0].data.subarray(0, 8)], PNG_SIGNATURE)
    assert.equal(captured.auth, 'Bearer test-key')
    assert.equal(captured.body.model, 'test-image-model')
    assert.equal(captured.body.prompt, 'cat')
    assert.equal(captured.body.n, 2)
    assert.equal(captured.body.size, '512x512')
  } finally {
    await closeServer(server)
  }

  const unconfigured = new OpenAiCompatProvider({ baseUrl: 'http://127.0.0.1:1', apiKey: '', model: '' })
  await assert.rejects(
    () => unconfigured.generate({ prompt: 'cat', negative: '', count: 1 }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )
  await assert.rejects(
    () =>
      unconfigured.edit({
        prompt: 'cat',
        negative: '',
        count: 1,
        images: [{ data: png, mime: 'image/png' }]
      }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )
})

test('OpenAI 兼容 Provider：参考图编辑调用 images/edits（multipart）', async () => {
  const png = makePng()
  const captured = []
  const { server, url } = await startServer(async (request, response) => {
    captured.push({
      auth: request.headers.authorization ?? '',
      contentType: request.headers['content-type'] ?? '',
      body: await readBody(request)
    })
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }))
  })
  try {
    const provider = new OpenAiCompatProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'test-image-model',
      timeoutMs: 5000
    })
    const two = await provider.edit({
      prompt: 'turn into clay style',
      negative: '',
      count: 1,
      size: 512,
      images: [
        { data: png, mime: 'image/png' },
        { data: png, mime: 'image/jpeg' }
      ]
    })
    assert.equal(two.images.length, 1)
    assert.equal(two.model, 'test-image-model')
    assert.equal(captured[0].auth, 'Bearer test-key')
    assert.ok(captured[0].contentType.includes('multipart/form-data'))
    assert.ok(captured[0].body.includes('name="prompt"'))
    assert.ok(captured[0].body.includes('turn into clay style'))
    assert.ok(captured[0].body.includes('name="model"'))
    assert.ok(captured[0].body.includes('test-image-model'))
    assert.ok(captured[0].body.includes('name="image[]"'))
    assert.ok(captured[0].body.includes('reference-1.png'))
    assert.ok(captured[0].body.includes('reference-2.jpg'))

    await provider.edit({
      prompt: 'one image',
      negative: '',
      count: 1,
      images: [{ data: png, mime: 'image/png' }]
    })
    assert.ok(captured[1].body.includes('name="image"'))
    assert.equal(captured[1].body.includes('name="image[]"'), false)
  } finally {
    await closeServer(server)
  }
})

test('硅基流动 Provider：文生请求 images/generations 并下载结果', async () => {
  const png = makePng()
  const captured = []
  const { server, url } = await startServer(async (request, response) => {
    if (request.method === 'GET') {
      // 对象存储实际会返回 application/octet-stream，服务端需按文件头嗅探
      response.setHeader('Content-Type', 'application/octet-stream')
      response.end(png)
      return
    }
    captured.push({
      auth: request.headers.authorization ?? '',
      watermark: request.headers['x-enable-watermark'] ?? '',
      body: JSON.parse(await readBody(request))
    })
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({ images: [{ url: `http://${request.headers.host}/file/1.png` }] })
    )
  })
  try {
    const provider = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: '',
      timeoutMs: 5000
    })
    const result = await provider.generate({
      prompt: '一只摸鱼的猫',
      negative: '文字',
      count: 2,
      size: 512,
      seed: 100
    })
    assert.equal(result.images.length, 2)
    assert.equal(result.model, 'Kwai-Kolors/Kolors')
    assert.equal(result.seed, 100)
    assert.equal(result.images[0].mime, 'image/png')
    assert.deepEqual([...result.images[0].data.subarray(0, 8)], PNG_SIGNATURE)
    assert.equal(captured.length, 2)
    const seeds = captured.map((item) => item.body.seed).sort((a, b) => a - b)
    assert.deepEqual(seeds, [100, 101])
    assert.equal(captured[0].auth, 'Bearer test-key')
    assert.equal(captured[0].watermark, '0')
    assert.equal(captured[0].body.model, 'Kwai-Kolors/Kolors')
    assert.equal(captured[0].body.prompt, '一只摸鱼的猫')
    assert.equal(captured[0].body.negative_prompt, '文字')
    assert.equal(captured[0].body.image_size, '1024x1024')
  } finally {
    await closeServer(server)
  }

  const unconfigured = new SiliconFlowProvider({
    baseUrl: 'http://127.0.0.1:1',
    apiKey: '',
    model: '',
    editModel: ''
  })
  assert.equal(unconfigured.capabilities.edit, false)
  await assert.rejects(
    () => unconfigured.generate({ prompt: 'cat', negative: '', count: 1 }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )
  await assert.rejects(
    () =>
      unconfigured.edit({
        prompt: 'cat',
        negative: '',
        count: 1,
        images: [{ data: png, mime: 'image/png' }]
      }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )
})

test('硅基流动 Provider：改图走同一接口的 images 数组且不传 image_size', async () => {
  const png = makePng()
  const captured = []
  const { server, url } = await startServer(async (request, response) => {
    if (request.method === 'GET') {
      response.setHeader('Content-Type', 'image/png')
      response.end(png)
      return
    }
    captured.push(JSON.parse(await readBody(request)))
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ images: [{ url: `http://${request.headers.host}/out.png` }] }))
  })
  try {
    const provider = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: 'Qwen/Qwen-Image-Edit-2509',
      timeoutMs: 5000
    })
    assert.equal(provider.capabilities.edit, true)
    assert.equal(provider.model, 'Kwai-Kolors/Kolors')
    const result = await provider.edit({
      prompt: '把表情改成震惊',
      negative: '',
      count: 1,
      size: 512,
      seed: 77,
      images: [
        { data: png, mime: 'image/png' },
        { data: png, mime: 'image/jpeg' }
      ]
    })
    assert.equal(result.images.length, 1)
    assert.equal(result.model, 'Qwen/Qwen-Image-Edit-2509')
    assert.equal(captured[0].model, 'Qwen/Qwen-Image-Edit-2509')
    assert.equal(captured[0].seed, 77)
    assert.equal('image_size' in captured[0], false)
    assert.equal(captured[0].images.length, 2)
    assert.ok(captured[0].images[0].url.startsWith('data:image/png;base64,'))
    assert.ok(captured[0].images[1].url.startsWith('data:image/jpeg;base64,'))
    assert.deepEqual([...result.images[0].data.subarray(0, 8)], PNG_SIGNATURE)

    // 旧版 Qwen/Qwen-Image-Edit 只允许 1 张参考图
    const single = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: 'Qwen/Qwen-Image-Edit',
      timeoutMs: 5000
    })
    await assert.rejects(
      () =>
        single.edit({
          prompt: 'x',
          negative: '',
          count: 1,
          images: [
            { data: png, mime: 'image/png' },
            { data: png, mime: 'image/png' }
          ]
        }),
      (error) => error instanceof AiError && error.code === 'AI_EDIT_TOO_MANY_IMAGES'
    )
  } finally {
    await closeServer(server)
  }
})

test('硅基流动 Provider：客户端取消信号中止上游请求，features 按模型给出', async () => {
  let abortedOnServer = false
  const { server, url } = await startServer((request, response) => {
    // 模拟慢生成：不返回响应，只在连接断开时记录
    response.on('close', () => {
      if (!response.writableEnded) abortedOnServer = true
    })
  })
  try {
    const provider = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: 'Qwen/Qwen-Image-Edit-2509',
      timeoutMs: 60000
    })
    assert.equal(provider.features.maxRefImages, 3)
    assert.equal(provider.features.supportsSize, false)
    assert.equal(provider.features.supportsNegative, true)
    assert.equal(provider.features.editSlow, true)

    const oldEdit = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: 'Qwen/Qwen-Image-Edit',
      timeoutMs: 60000
    })
    assert.equal(oldEdit.features.maxRefImages, 1)

    const controller = new AbortController()
    setTimeout(() => controller.abort(), 80)
    await assert.rejects(
      () => provider.generate({ prompt: '慢图', negative: '', count: 1 }, controller.signal),
      (error) => error instanceof AiError && error.code === 'AI_CANCELLED'
    )
    for (let index = 0; index < 25 && !abortedOnServer; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(abortedOnServer, true)
  } finally {
    server.closeAllConnections?.()
    await closeServer(server)
  }
})

test('火山方舟 Provider：文生请求体（b64_json / 无水印 / 1K / 4.0 不传 seed）与并发多张', async () => {
  const png = makePng()
  const calls = []
  const { server, url } = await startServer(async (request, response) => {
    const raw = await readBody(request)
    calls.push({
      url: request.url,
      method: request.method,
      auth: request.headers.authorization ?? '',
      body: raw ? JSON.parse(raw) : null
    })
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        model: 'doubao-seedream-4-0-260415',
        data: [{ b64_json: png.toString('base64'), output_format: 'png' }]
      })
    )
  })
  try {
    const provider = new ArkProvider({
      baseUrl: url,
      apiKey: 'ark-key',
      model: 'doubao-seedream-4-0-260415',
      timeoutMs: 30000
    })
    assert.equal(provider.id, 'ark')
    assert.equal(provider.capabilities.generate, true)
    assert.equal(provider.capabilities.edit, true)
    assert.equal(provider.features.maxRefImages, 14)
    assert.equal(provider.features.supportsSize, false)
    assert.equal(provider.features.supportsNegative, false)
    assert.equal(provider.features.editSlow, false)
    assert.equal(provider.features.supportsAspect, true)
    assert.equal(provider.features.supportsTransparent, false)

    const result = await provider.generate({
      prompt: '一只橘猫举着大拇指',
      negative: '模糊',
      count: 2,
      size: 512,
      seed: 7
    })
    assert.equal(result.model, 'doubao-seedream-4-0-260415')
    assert.equal(result.seed, 7)
    assert.equal(result.images.length, 2)
    assert.equal(result.images[0].mime, 'image/png')
    assert.equal(calls.length, 2)
    for (const call of calls) {
      assert.equal(call.url, '/images/generations')
      assert.equal(call.method, 'POST')
      assert.equal(call.auth, 'Bearer ark-key')
      assert.equal(call.body.model, 'doubao-seedream-4-0-260415')
      assert.equal(call.body.prompt, '一只橘猫举着大拇指')
      assert.equal(call.body.size, '1K')
      assert.equal(call.body.response_format, 'b64_json')
      assert.equal(call.body.watermark, false)
      assert.equal(call.body.image, undefined)
      assert.equal(call.body.seed, undefined)
      assert.equal(call.body.negative_prompt, undefined)
    }

    // 指定画面比例：按比例换算成像素 size（3:4 → 1152x1536）
    calls.length = 0
    await provider.generate({ prompt: '竖版表情', negative: '', count: 1, aspect: '3:4' })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.size, '1152x1536')

    // Seedream 4.0 不支持透明直出：transparent 会被忽略（不传 background / output_format）
    calls.length = 0
    await provider.generate({ prompt: '透明图', negative: '', count: 1, transparent: true })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.background, undefined)
    assert.equal(calls[0].body.output_format, undefined)
  } finally {
    await closeServer(server)
  }
})

test('火山方舟 Provider：参考图改图（单图 string / 多图数组）、模型特征与 SeedEdit', async () => {
  const png = makePng()
  const calls = []
  const { server, url } = await startServer(async (request, response) => {
    const raw = await readBody(request)
    calls.push({ body: raw ? JSON.parse(raw) : null })
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ data: [{ b64_json: png.toString('base64'), output_format: 'png' }] }))
  })
  try {
    // 文生 5.5 + 改图 4.0：参考图上限按改图模型（4.0 → 14 张）
    const provider = new ArkProvider({
      baseUrl: url,
      apiKey: 'ark-key',
      model: 'doubao-seedream-5-5-261028',
      editModel: 'doubao-seedream-4-0-260415',
      timeoutMs: 30000
    })
    assert.equal(provider.features.maxRefImages, 14)

    const single = await provider.edit({
      prompt: '把表情改成震惊',
      negative: '',
      count: 1,
      images: [{ data: png, mime: 'image/png' }]
    })
    assert.equal(single.images.length, 1)
    assert.equal(typeof calls[0].body.image, 'string')
    assert.ok(calls[0].body.image.startsWith('data:image/png;base64,'))
    assert.equal(calls[0].body.size, '1K')

    const multi = await provider.edit({
      prompt: '把图1的角色换成图2的角色',
      negative: '',
      count: 1,
      aspect: '16:9',
      images: [
        { data: png, mime: 'image/png' },
        { data: png, mime: 'image/jpeg' }
      ]
    })
    assert.equal(multi.images.length, 1)
    assert.ok(Array.isArray(calls[1].body.image))
    assert.equal(calls[1].body.image.length, 2)
    assert.ok(calls[1].body.image[1].startsWith('data:image/jpeg;base64,'))
    assert.equal(calls[1].body.size, '2048x1152')

    // 未配 ARK_MODEL_EDIT 时改图沿用 ARK_MODEL；5.x 参考图上限 10 张
    const sameModel = new ArkProvider({
      baseUrl: url,
      apiKey: 'k',
      model: 'doubao-seedream-5-5-261028',
      timeoutMs: 30000
    })
    assert.equal(sameModel.capabilities.generate, true)
    assert.equal(sameModel.capabilities.edit, true)
    assert.equal(sameModel.model, 'doubao-seedream-5-5-261028')
    assert.equal(sameModel.features.maxRefImages, 10)
    assert.equal(sameModel.features.supportsTransparent, true)

    // Seedream 5.5：透明直出 → background=transparent + output_format=png（文生 / 改图都带）
    calls.length = 0
    await sameModel.generate({ prompt: '透明贴纸', negative: '', count: 1, transparent: true })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.background, 'transparent')
    assert.equal(calls[0].body.output_format, 'png')

    calls.length = 0
    await sameModel.edit({
      prompt: '保持透明背景',
      negative: '',
      count: 1,
      transparent: true,
      images: [{ data: png, mime: 'image/png' }]
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].body.background, 'transparent')
    assert.equal(calls[0].body.output_format, 'png')

    // Seedream 5.0-pro / flash 不支持透明直出（只支持输入单张透明 PNG 的图生图）
    const flash = new ArkProvider({
      baseUrl: url,
      apiKey: 'k',
      model: 'doubao-seedream-5-0-flash-260915',
      timeoutMs: 30000
    })
    assert.equal(flash.features.supportsAspect, true)
    assert.equal(flash.features.supportsTransparent, false)

    // SeedEdit：只能编辑、1 张参考图、adaptive 尺寸、带 seed（按张递增）
    const seedEdit = new ArkProvider({
      baseUrl: url,
      apiKey: 'k',
      model: 'doubao-seededit-3-0-i2i-250628',
      timeoutMs: 30000
    })
    assert.equal(seedEdit.capabilities.generate, false)
    assert.equal(seedEdit.capabilities.edit, true)
    assert.equal(seedEdit.features.maxRefImages, 1)
    assert.equal(seedEdit.features.supportsAspect, false)
    assert.equal(seedEdit.features.supportsTransparent, false)
    calls.length = 0
    const edited = await seedEdit.edit({
      prompt: '改表情',
      negative: '',
      count: 2,
      seed: 100,
      images: [{ data: png, mime: 'image/png' }]
    })
    assert.equal(edited.images.length, 2)
    assert.equal(calls.length, 2)
    const seeds = calls.map((call) => call.body.seed).sort((a, b) => a - b)
    assert.deepEqual(seeds, [100, 101])
    for (const call of calls) {
      assert.equal(call.body.size, 'adaptive')
      assert.equal(typeof call.body.image, 'string')
    }
    await assert.rejects(
      () =>
        seedEdit.edit({
          prompt: 'x',
          negative: '',
          count: 1,
          images: [
            { data: png, mime: 'image/png' },
            { data: png, mime: 'image/png' }
          ]
        }),
      (error) => error instanceof AiError && error.code === 'AI_EDIT_TOO_MANY_IMAGES'
    )
    await assert.rejects(
      () => seedEdit.generate({ prompt: 'x', negative: '', count: 1 }),
      (error) => error instanceof AiError && error.code === 'AI_GENERATE_UNSUPPORTED'
    )
  } finally {
    await closeServer(server)
  }
})

test('火山方舟 Provider：错误信息、url 下载嗅探、未配置与取消信号', async () => {
  // 上游错误：把 error.message 带出来
  const failing = await startServer(async (request, response) => {
    await readBody(request)
    response.statusCode = 400
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({ error: { code: 'InvalidParameter', message: 'The model does not exist' } })
    )
  })
  try {
    const provider = new ArkProvider({
      baseUrl: failing.url,
      apiKey: 'k',
      model: 'doubao-seedream-4-0-260415',
      timeoutMs: 5000
    })
    await assert.rejects(
      () => provider.generate({ prompt: 'x', negative: '', count: 1 }),
      (error) =>
        error instanceof AiError &&
        error.code === 'AI_PROVIDER_ERROR' &&
        error.message.includes('火山方舟') &&
        error.message.includes('The model does not exist')
    )
  } finally {
    await closeServer(failing.server)
  }

  // response_format=url 时下载并按文件头嗅探 MIME（octet-stream 也能认成 PNG）
  const png = makePng()
  const urlServer = await startServer(async (request, response) => {
    if (request.method === 'GET') {
      response.setHeader('Content-Type', 'application/octet-stream')
      response.end(png)
      return
    }
    await readBody(request)
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        data: [
          {
            url: `http://127.0.0.1:${urlServer.server.address().port}/img`,
            output_format: 'jpeg'
          }
        ]
      })
    )
  })
  try {
    const provider = new ArkProvider({
      baseUrl: urlServer.url,
      apiKey: 'k',
      model: 'doubao-seedream-4-0-260415',
      timeoutMs: 5000
    })
    const result = await provider.generate({ prompt: 'x', negative: '', count: 1 })
    assert.equal(result.images[0].mime, 'image/png')
  } finally {
    await closeServer(urlServer.server)
  }

  // 未配置 Key / 模型
  const unconfigured = new ArkProvider({
    baseUrl: 'http://127.0.0.1:1',
    apiKey: '',
    model: '',
    timeoutMs: 1000
  })
  await assert.rejects(
    () => unconfigured.generate({ prompt: 'x', negative: '', count: 1 }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )
  await assert.rejects(
    () =>
      unconfigured.edit({
        prompt: 'x',
        negative: '',
        count: 1,
        images: [{ data: makePng(), mime: 'image/png' }]
      }),
    (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
  )

  // 客户端取消信号中止上游请求
  let abortedOnServer = false
  const slow = await startServer((request, response) => {
    response.on('close', () => {
      if (!response.writableEnded) abortedOnServer = true
    })
  })
  try {
    const provider = new ArkProvider({
      baseUrl: slow.url,
      apiKey: 'k',
      model: 'doubao-seedream-4-0-260415',
      timeoutMs: 60000
    })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 80)
    await assert.rejects(
      () => provider.generate({ prompt: '慢图', negative: '', count: 1 }, controller.signal),
      (error) => error instanceof AiError && error.code === 'AI_CANCELLED'
    )
    for (let index = 0; index < 25 && !abortedOnServer; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(abortedOnServer, true)
  } finally {
    slow.server.closeAllConnections?.()
    await closeServer(slow.server)
  }
})

test('服务商模型列表：方舟默认模型排最前 + ARK_MODEL_OPTIONS 去重，可按模型覆盖创建 Provider', async () => {
  // 默认模型（ARK_MODEL）在最前，其余按 ARK_MODEL_OPTIONS 顺序去重
  assert.deepEqual(aiModelOptions('ark'), [
    'doubao-seedream-5-0-flash-260915',
    'doubao-seedream-5-0-pro-260628',
    'doubao-seedream-5-5-261028'
  ])
  assert.deepEqual(aiModelOptions('siliconflow'), [])
  assert.deepEqual(aiModelOptions('mock'), [])

  const defaultProvider = getAiProvider('ark')
  assert.equal(defaultProvider.model, 'doubao-seedream-5-0-flash-260915')
  assert.equal(defaultProvider.features.supportsTransparent, false)

  // 模型覆盖：文生与改图都切换到所选模型（选 5.5 后透明直出能力出现）
  const upgraded = getAiProvider('ark', 'doubao-seedream-5-5-261028')
  assert.equal(upgraded.model, 'doubao-seedream-5-5-261028')
  assert.equal(upgraded.capabilities.edit, true)
  assert.equal(upgraded.features.maxRefImages, 10)
  assert.equal(upgraded.features.supportsAspect, true)
  assert.equal(upgraded.features.supportsTransparent, true)

  // 用户自带 Key：服务端没配 ARK_API_KEY 时 ark 未配置，带上用户 Key 后视为可用（probe 不再提示未配置）
  assert.equal(isAiProviderConfigured('ark'), false)
  assert.equal(isAiProviderConfigured('ark', new Set(['ark'])), true)
  assert.equal(isAiProviderConfigured('siliconflow'), false)
  assert.equal(isAiProviderConfigured('siliconflow', new Set(['siliconflow'])), false) // 还缺 AI_MODEL
  assert.equal(listAiProviders().find((item) => item.id === 'ark').configured, false)
  assert.equal(
    listAiProviders(new Set(['ark'])).find((item) => item.id === 'ark').configured,
    true
  )
  const withoutKey = await getAiProvider('ark').probe()
  assert.equal(withoutKey.online, false)
  const withUserKey = await getAiProvider('ark', undefined, { apiKey: 'user-ark-key' }).probe()
  assert.equal(withUserKey.online, true)
})

test('AI 配文解析：围栏 JSON / 前后解释 / 字符串配文 / 标签清洗与非法返回', () => {
  const fenced = parseCaptionContent(
    '```json\n{"title":" #好耶# ","description":"一只开心的小猫","meme":"","captions":["好耶！","冲鸭","收到收到","第四条不要"],"tags":["#打工人","#打工人"," 摸鱼 ","","超长标签超长标签超长标签超长标签","开心"]}\n```'
  )
  assert.equal(fenced.title, '好耶')
  assert.equal(fenced.description, '一只开心的小猫')
  assert.equal(fenced.meme, '')
  assert.deepEqual(fenced.captions, [
    { tone: '可爱', text: '好耶！' },
    { tone: '吐槽', text: '冲鸭' },
    { tone: '阴阳', text: '收到收到' }
  ])
  assert.deepEqual(fenced.tags, ['打工人', '摸鱼', '超长标签超长标签超长标签', '开心'])

  const wrapped = parseCaptionContent(
    '好的，结果如下：\n{"title":"无语","meme":"我真的会谢","captions":[{"tone":"可爱","text":"..."},{"tone":"","text":"行吧"},{"tone":"阴阳","text":"厉害"}],"tags":["无语"]}\n希望有帮助'
  )
  assert.equal(wrapped.title, '无语')
  assert.equal(wrapped.description, '')
  assert.equal(wrapped.meme, '我真的会谢')
  assert.equal(wrapped.captions.length, 3)
  assert.equal(wrapped.captions[1].tone, '吐槽')
  assert.deepEqual(wrapped.captions.map((item) => item.tone), ['可爱', '吐槽', '阴阳'])

  assert.throws(
    () => parseCaptionContent('not json at all'),
    (error) => error instanceof AiError && error.code === 'AI_CAPTION_INVALID'
  )
  assert.throws(
    () => parseCaptionContent(''),
    (error) => error instanceof AiError && error.code === 'AI_CAPTION_INVALID'
  )
  assert.throws(
    () => parseCaptionContent('{}'),
    (error) => error instanceof AiError && error.code === 'AI_CAPTION_INVALID'
  )

  // 发出去的请求：图片在前、文字在后、detail=low，补充说明写进提示词
  const messages = buildCaptionMessages({ data: makePng(), mime: 'image/png' }, '给老板用')
  assert.equal(messages[0].role, 'system')
  assert.ok(messages[0].content.includes('JSON'))
  assert.ok(messages[0].content.includes('description'))
  const content = messages[1].content
  assert.equal(content[0].type, 'image_url')
  assert.ok(content[0].image_url.url.startsWith('data:image/png;base64,'))
  assert.equal(content[0].image_url.detail, 'low')
  assert.equal(content[1].type, 'text')
  assert.ok(content[1].text.includes('给老板用'))
  assert.ok(content[1].text.includes('图片描述'))
})

test('Mock Provider：AI 配文返回完整结构（标题 / 梗名 / 3 条语气 / 标签）', async () => {
  const provider = new MockProvider()
  assert.equal(provider.capabilities.caption, true)
  assert.equal(provider.captionModel, 'mock-caption-v1')
  // 服务端默认 AI_PROVIDER=mock（演示模式）时配文自动选 mock
  assert.equal(resolveCaptionProviderId(), 'mock')
  assert.equal(resolveCaptionProviderId(new Set(['ark'])), 'mock')
  const result = await provider.caption({
    image: { data: makePng(), mime: 'image/png' },
    hint: '给老板用'
  })
  assert.equal(result.model, 'mock-caption-v1')
  assert.ok(result.title.length > 0)
  assert.ok(result.description.length > 0)
  assert.ok(result.meme.length > 0)
  assert.equal(result.captions.length, 3)
  assert.deepEqual(result.captions.map((item) => item.tone), ['可爱', '吐槽', '阴阳'])
  assert.ok(result.tags.length >= 3)
  // 不同补充说明会拿到不同示例，方便演示与手测区分
  const other = await provider.caption({ image: { data: makePng(), mime: 'image/png' }, hint: '' })
  assert.ok(other.title.length > 0)
})

test('硅基流动 Provider：AI 配文走 chat/completions（视觉模型 + data URL 图片）', async () => {
  const png = makePng()
  const captured = []
  const { server, url } = await startServer(async (request, response) => {
    captured.push({
      path: request.url,
      auth: request.headers.authorization ?? '',
      body: JSON.parse(await readBody(request))
    })
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        model: 'Qwen/Qwen3-VL-8B-Instruct',
        choices: [
          {
            message: {
              content:
                '```json\n{"title":"摸鱼小猫","description":"一只圆滚滚的卡通橘猫趴在桌边，眯着眼笑。","meme":"摸鱼","captions":[{"tone":"可爱","text":"摸鱼喵"},{"tone":"吐槽","text":"活干不完"},{"tone":"阴阳","text":"收到马上处理"}],"tags":["摸鱼","猫猫"]}\n```'
            }
          }
        ]
      })
    )
  })
  try {
    const provider = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: 'test-key',
      model: 'Kwai-Kolors/Kolors',
      editModel: '',
      captionModel: 'Qwen/Qwen3-VL-8B-Instruct',
      timeoutMs: 5000
    })
    assert.equal(provider.capabilities.caption, true)
    assert.equal(provider.captionModel, 'Qwen/Qwen3-VL-8B-Instruct')
    const result = await provider.caption({
      image: { data: png, mime: 'image/png' },
      hint: '给老板用'
    })
    assert.equal(result.title, '摸鱼小猫')
    assert.ok(result.description.includes('橘猫'))
    assert.equal(result.meme, '摸鱼')
    assert.equal(result.captions.length, 3)
    assert.deepEqual(result.tags, ['摸鱼', '猫猫'])
    assert.equal(result.model, 'Qwen/Qwen3-VL-8B-Instruct')
    assert.equal(captured.length, 1)
    assert.equal(captured[0].path, '/chat/completions')
    assert.equal(captured[0].auth, 'Bearer test-key')
    assert.equal(captured[0].body.model, 'Qwen/Qwen3-VL-8B-Instruct')
    assert.equal(captured[0].body.max_tokens, 700)
    const content = captured[0].body.messages[1].content
    assert.equal(content[0].type, 'image_url')
    assert.ok(content[0].image_url.url.startsWith('data:image/png;base64,'))
    assert.equal(content[0].image_url.detail, 'low')
    assert.ok(content[1].text.includes('给老板用'))

    // 未配置 Key / 配文模型：503
    const noKey = new SiliconFlowProvider({
      baseUrl: url,
      apiKey: '',
      model: 'Kwai-Kolors/Kolors',
      captionModel: 'Qwen/Qwen3-VL-8B-Instruct'
    })
    await assert.rejects(
      () => noKey.caption({ image: { data: png, mime: 'image/png' } }),
      (error) => error instanceof AiError && error.code === 'AI_NOT_CONFIGURED'
    )
  } finally {
    await closeServer(server)
  }
})

test('火山方舟 Provider：AI 配文关闭思考模式、非思考模型不传并透传错误', async () => {
  const png = makePng()
  const captured = []
  let failNext = false
  const { server, url } = await startServer(async (request, response) => {
    captured.push({ path: request.url, body: JSON.parse(await readBody(request)) })
    response.setHeader('Content-Type', 'application/json')
    if (failNext) {
      response.statusCode = 404
      response.end(
        JSON.stringify({
          error: { message: 'The model does not exist', code: 'ModelNotFound' }
        })
      )
      return
    }
    response.end(
      JSON.stringify({
        model: captured[captured.length - 1].body.model,
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '破防了',
                description: '一只卡通猫猫戴着歪歪的圣诞帽，背景是红色和绿色。',
                meme: '破防了',
                captions: [
                  { tone: '可爱', text: '呜' },
                  { tone: '吐槽', text: '啊' },
                  { tone: '阴阳', text: '呵' }
                ],
                tags: ['破防', '日常']
              })
            }
          }
        ]
      })
    )
  })
  try {
    const thinking = new ArkProvider({
      baseUrl: url,
      apiKey: 'ark-key',
      model: 'doubao-seedream-5-0-flash-260915',
      captionModel: 'doubao-seed-1-6-flash-250828',
      timeoutMs: 5000
    })
    assert.equal(thinking.capabilities.caption, true)
    const result = await thinking.caption({
      image: { data: png, mime: 'image/png' },
      hint: '上班场景'
    })
    assert.equal(result.title, '破防了')
    assert.ok(result.description.includes('圣诞帽'))
    assert.equal(result.model, 'doubao-seed-1-6-flash-250828')
    assert.equal(captured[0].path, '/chat/completions')
    assert.deepEqual(captured[0].body.thinking, { type: 'disabled' })
    assert.equal(captured[0].body.messages[1].content[0].image_url.detail, 'low')
    assert.ok(captured[0].body.messages[1].content[1].text.includes('上班场景'))

    const plain = new ArkProvider({
      baseUrl: url,
      apiKey: 'ark-key',
      captionModel: 'doubao-1-5-vision-pro-32k-250115',
      timeoutMs: 5000
    })
    await plain.caption({ image: { data: png, mime: 'image/png' } })
    assert.equal('thinking' in captured[1].body, false)

    failNext = true
    await assert.rejects(
      () => plain.caption({ image: { data: png, mime: 'image/png' } }),
      (error) =>
        error instanceof AiError &&
        error.code === 'AI_PROVIDER_ERROR' &&
        error.message.includes('火山方舟配文失败') &&
        error.message.includes('ARK_CAPTION_MODEL')
    )
  } finally {
    await closeServer(server)
  }
})

after(() => {
  try {
    rmSync(tempDir, { recursive: true, force: true })
  } catch {
    // Windows 上文件仍被占用时忽略
  }
})
