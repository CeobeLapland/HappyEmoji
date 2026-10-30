package com.happyemoji.app;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

@CapacitorPlugin(name = "ReceiveShare")
public class ReceiveSharePlugin extends Plugin {

    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private static final int MAX_IMAGES = 20;

    private JSObject pending;
    private Intent lastHandledIntent;

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        lastHandledIntent = intent;
        JSObject parsed = parseIntent(intent);
        if (parsed != null) {
            pending = parsed;
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || intent == lastHandledIntent) return;
        lastHandledIntent = intent;
        JSObject parsed = parseIntent(intent);
        if (parsed != null) {
            notifyListeners("shareReceived", parsed);
        }
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSObject result = pending != null ? pending : new JSObject();
        if (!result.has("images")) {
            result.put("images", new JSArray());
        }
        pending = null;
        call.resolve(result);
    }

    private JSObject parseIntent(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return null;
        }

        LinkedHashSet<Uri> uris = new LinkedHashSet<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri single = readStream(intent);
            if (single != null) uris.add(single);
        } else {
            uris.addAll(readStreams(intent));
        }
        if (uris.isEmpty()) return null;

        JSArray images = new JSArray();
        for (Uri uri : uris) {
            if (images.length() >= MAX_IMAGES) break;
            byte[] bytes = readBytes(uri);
            if (bytes == null) continue;

            String mime = getContext().getContentResolver().getType(uri);
            if (mime == null) mime = intent.getType();

            JSObject image = new JSObject();
            image.put("name", resolveName(uri, mime));
            image.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
            images.put(image);
        }
        if (images.length() == 0) return null;

        JSObject result = new JSObject();
        result.put("images", images);
        return result;
    }

    @SuppressWarnings("deprecation")
    private Uri readStream(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }
        Object value = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return value instanceof Uri ? (Uri) value : null;
    }

    @SuppressWarnings("deprecation")
    private List<Uri> readStreams(Intent intent) {
        ArrayList<Uri> result = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
            if (uris != null) result.addAll(uris);
        } else {
            Object value = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (value instanceof ArrayList) {
                for (Object item : (ArrayList<?>) value) {
                    if (item instanceof Uri) result.add((Uri) item);
                }
            }
        }
        return result;
    }

    private byte[] readBytes(Uri uri) {
        try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
            if (input == null) return null;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                if (output.size() > MAX_BYTES) return null;
            }
            return output.toByteArray();
        } catch (Exception error) {
            return null;
        }
    }

    private String resolveName(Uri uri, String mime) {
        String name = null;
        try (Cursor cursor = getContext()
                .getContentResolver()
                .query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) name = cursor.getString(index);
            }
        } catch (Exception ignored) {
            // 有些分享源不提供名字，退回时间戳命名
        }
        if (name == null || name.trim().isEmpty()) {
            name = "共享图片-" + System.currentTimeMillis();
        }
        if (!name.contains(".")) {
            name = name + "." + extensionOf(mime);
        }
        return name;
    }

    private String extensionOf(String mime) {
        if (mime == null) return "png";
        switch (mime) {
            case "image/jpeg":
                return "jpg";
            case "image/gif":
                return "gif";
            case "image/webp":
                return "webp";
            default:
                return "png";
        }
    }
}
