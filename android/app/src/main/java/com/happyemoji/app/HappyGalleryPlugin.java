package com.happyemoji.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "HappyGallery")
public class HappyGalleryPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("fileName", "HappyEmoji");
        String mime = call.getString("mime", "image/png");
        if (data == null) {
            call.reject("缺少图片数据");
            return;
        }

        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            String fileName = withExtension(
                    name.replaceAll("\\.(png|jpe?g|gif|webp)$", ""),
                    mime
            );

            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(
                        MediaStore.MediaColumns.RELATIVE_PATH,
                        Environment.DIRECTORY_PICTURES + "/HappyEmoji"
                );
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            } else {
                File directory = new File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                        "HappyEmoji"
                );
                if (!directory.exists() && !directory.mkdirs()) {
                    call.reject("无法创建相册目录");
                    return;
                }
                values.put(MediaStore.MediaColumns.DATA, new File(directory, fileName).getAbsolutePath());
            }

            Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                call.reject("系统相册拒绝写入");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try (OutputStream output = resolver.openOutputStream(uri)) {
                    if (output == null) {
                        call.reject("无法打开相册写入流");
                        return;
                    }
                    output.write(bytes);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, done, null, null);
            } else {
                try (FileOutputStream output = new FileOutputStream(
                        new File(
                                new File(
                                        Environment.getExternalStoragePublicDirectory(
                                                Environment.DIRECTORY_PICTURES
                                        ),
                                        "HappyEmoji"
                                ),
                                fileName
                        )
                )) {
                    output.write(bytes);
                }
            }

            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("保存到相册失败", error);
        }
    }

    private String withExtension(String name, String mime) {
        String extension;
        switch (mime == null ? "" : mime) {
            case "image/jpeg":
                extension = "jpg";
                break;
            case "image/gif":
                extension = "gif";
                break;
            case "image/webp":
                extension = "webp";
                break;
            default:
                extension = "png";
                break;
        }
        return name + "." + extension;
    }
}
