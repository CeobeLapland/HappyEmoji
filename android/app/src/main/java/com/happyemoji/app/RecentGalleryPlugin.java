package com.happyemoji.app;

import android.Manifest;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
        name = "RecentGallery",
        permissions = {
                @Permission(alias = "images", strings = { Manifest.permission.READ_MEDIA_IMAGES }),
                @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
        }
)
public class RecentGalleryPlugin extends Plugin {

    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private static final int MAX_RESULTS = 50;

    @PluginMethod
    public void checkAccess(PluginCall call) {
        respondAccess(call);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (getPermissionState(permissionAlias()) == PermissionState.GRANTED) {
            respondAccess(call);
            return;
        }
        requestPermissionForAlias(permissionAlias(), call, "accessCallback");
    }

    @PermissionCallback
    private void accessCallback(PluginCall call) {
        respondAccess(call);
    }

    @PluginMethod
    public void listSince(PluginCall call) {
        long since = readLong(call, "since", 0L);
        String scope = call.getString("scope", "chat");
        List<ImageEntry> entries = queryImages(since, scope);

        JSArray images = new JSArray();
        for (ImageEntry entry : entries) {
            JSObject image = new JSObject();
            image.put("id", entry.id);
            image.put("name", entry.name);
            image.put("mime", entry.mime);
            image.put("dateAdded", entry.dateAdded);
            images.put(image);
        }
        JSObject result = new JSObject();
        result.put("images", images);
        call.resolve(result);
    }

    @PluginMethod
    public void read(PluginCall call) {
        Long id = readLong(call, "id", null);
        String name = call.getString("name", "相册图片");
        if (id == null) {
            call.reject("缺少图片 id");
            return;
        }

        Uri uri = ContentUris.withAppendedId(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                id
        );
        byte[] bytes = readBytes(uri);
        if (bytes == null) {
            call.reject("读取相册图片失败");
            return;
        }

        JSObject result = new JSObject();
        result.put("name", name);
        result.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
        call.resolve(result);
    }

    private String permissionAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "images" : "storage";
    }

    private long readLong(PluginCall call, String key, long defaultValue) {
        Long value = readLong(call, key, null);
        return value == null ? defaultValue : value;
    }

    private Long readLong(PluginCall call, String key, Long defaultValue) {
        Object value = call.getData().opt(key);
        if (value instanceof Number) {
            return ((Number) value).longValue();
        }
        return defaultValue;
    }

    private void respondAccess(PluginCall call) {
        boolean granted = getPermissionState(permissionAlias()) == PermissionState.GRANTED;
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    private List<ImageEntry> queryImages(long since, String scope) {
        List<ImageEntry> entries = new ArrayList<>();
        if (!hasAccess()) return entries;

        String pathColumn = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? MediaStore.MediaColumns.RELATIVE_PATH
                : MediaStore.MediaColumns.DATA;

        List<String> args = new ArrayList<>();
        StringBuilder selection = new StringBuilder();
        selection.append(MediaStore.MediaColumns.DATE_ADDED).append(" > ?");
        args.add(String.valueOf(since));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            selection.append(" AND ").append(pathColumn).append(" NOT LIKE ?");
            args.add("%HappyEmoji%");
        }

        String[] keywords;
        if ("chat-screenshots".equals(scope)) {
            keywords = new String[] {
                    "%WeiXin%", "%WeChat%", "%MicroMsg%", "%QQ%", "%Tencent%",
                    "%Screenshots%", "%截图%"
            };
        } else if ("chat".equals(scope)) {
            keywords = new String[] { "%WeiXin%", "%WeChat%", "%MicroMsg%", "%QQ%", "%Tencent%" };
        } else {
            keywords = null;
        }

        if (keywords != null) {
            selection.append(" AND (");
            for (int index = 0; index < keywords.length; index += 1) {
                if (index > 0) selection.append(" OR ");
                selection.append(pathColumn).append(" LIKE ?");
                args.add(keywords[index]);
            }
            selection.append(")");
        }

        String[] projection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? new String[] {
                    MediaStore.MediaColumns._ID,
                    MediaStore.MediaColumns.DISPLAY_NAME,
                    MediaStore.MediaColumns.MIME_TYPE,
                    MediaStore.MediaColumns.DATE_ADDED,
                    MediaStore.MediaColumns.RELATIVE_PATH
                }
                : new String[] {
                    MediaStore.MediaColumns._ID,
                    MediaStore.MediaColumns.DISPLAY_NAME,
                    MediaStore.MediaColumns.MIME_TYPE,
                    MediaStore.MediaColumns.DATE_ADDED,
                    MediaStore.MediaColumns.DATA
                };

        try (Cursor cursor = getContext().getContentResolver().query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection.toString(),
                args.toArray(new String[0]),
                MediaStore.MediaColumns.DATE_ADDED + " ASC"
        )) {
            if (cursor == null) return entries;

            while (cursor.moveToNext() && entries.size() < MAX_RESULTS) {
                long id = cursor.getLong(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                long dateAdded = cursor.getLong(3);
                String path = cursor.getString(4);
                if (!supported(mime, name)) continue;
                entries.add(new ImageEntry(id, name, mime, dateAdded));
            }
        } catch (Exception ignored) {
            // 权限被撤销或系统相册不可读时返回空列表，由界面提示
        }
        return entries;
    }

    private boolean hasAccess() {
        return getContext().checkSelfPermission(
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        ? Manifest.permission.READ_MEDIA_IMAGES
                        : Manifest.permission.READ_EXTERNAL_STORAGE
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean supported(String mime, String name) {
        String value = (mime == null ? "" : mime).toLowerCase();
        if (value.startsWith("image/")) {
            return value.equals("image/png")
                    || value.equals("image/jpeg")
                    || value.equals("image/gif")
                    || value.equals("image/webp");
        }
        String lower = (name == null ? "" : name).toLowerCase();
        return lower.endsWith(".png")
                || lower.endsWith(".jpg")
                || lower.endsWith(".jpeg")
                || lower.endsWith(".gif")
                || lower.endsWith(".webp");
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

    private static class ImageEntry {
        final long id;
        final String name;
        final String mime;
        final long dateAdded;

        ImageEntry(long id, String name, String mime, long dateAdded) {
            this.id = id;
            this.name = name;
            this.mime = mime;
            this.dateAdded = dateAdded;
        }
    }
}
