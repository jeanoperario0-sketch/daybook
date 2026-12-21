package com.daybook.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.daybook.app.database.DaybookDatabasePlugin;
import com.daybook.app.files.DaybookFilesPlugin;
import com.daybook.app.security.DaybookSecurityPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge starts.
        registerPlugin(DaybookDatabasePlugin.class);
        registerPlugin(DaybookSecurityPlugin.class);
        registerPlugin(DaybookFilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
