package com.happyemoji.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

@CapacitorPlugin(name = "Ocr")
public class OcrPlugin extends Plugin {

    private TextRecognizer recognizer;

    private TextRecognizer recognizer() {
        if (recognizer == null) {
            recognizer = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
        }
        return recognizer;
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("图片内容为空");
            return;
        }

        long started = System.currentTimeMillis();
        final Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception error) {
            call.reject("OCR 图片准备失败");
            return;
        }
        if (bitmap == null) {
            call.reject("无法解析图片");
            return;
        }

        recognizer()
            .process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener(result -> {
                try {
                    JSObject out = new JSObject();
                    out.put("text", normalize(result));
                    out.put("confidence", averageConfidence(result));
                    out.put("durationMs", System.currentTimeMillis() - started);
                    call.resolve(out);
                } finally {
                    bitmap.recycle();
                }
            })
            .addOnFailureListener(error -> {
                bitmap.recycle();
                String message = error.getMessage();
                call.reject("文字识别失败" + (message == null || message.trim().isEmpty() ? "，请重试" : "：" + message));
            });
    }

    private String normalize(Text result) {
        String raw = result.getText();
        if (raw == null) return "";
        return raw.replace("\r\n", "\n").trim();
    }

    private int averageConfidence(Text result) {
        double sum = 0;
        int count = 0;
        for (Text.TextBlock block : result.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                for (Text.Element element : line.getElements()) {
                    float confidence = element.getConfidence();
                    if (Float.isNaN(confidence) || confidence < 0f) continue;
                    sum += confidence;
                    count += 1;
                }
            }
        }
        if (count == 0) return 0;
        double score = sum / count;
        if (score <= 1.0) score *= 100;
        return Math.max(0, Math.min(100, (int) Math.round(score)));
    }
}
