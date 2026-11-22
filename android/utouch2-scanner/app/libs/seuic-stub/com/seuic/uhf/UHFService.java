package com.seuic.uhf;

import android.content.Context;
import java.util.List;

public class UHFService {
    // Runtime fields so the gun's real UHF library supplies the IDs.
    public static int PARAMETER_LINK_PROFILE = Integer.valueOf(0);
    public static int PARAMETER_INVENTORY_SESSION = Integer.valueOf(0);
    public static int PARAMETER_INVENTORY_SESSION_TARGET = Integer.valueOf(0);
    // Verified via javap -constants on app/libs/uhf.jar: SPEED=3, STARTQVALUE=9.
    public static int PARAMETER_INVENTORY_SPEED = Integer.valueOf(3);
    public static int PARAMETER_ALGORITHM_STARTQVALUE = Integer.valueOf(9);
    public static int PARAMETER_EXTENSIONS_TAGFOCUS = Integer.valueOf(0);
    public static int PARAMETER_EXTENSIONS_FASTID = Integer.valueOf(0);
    public static int PARAMETER_CLEAR_EPCLIST_WHEN_START_INVENTORY = Integer.valueOf(0);
    public static int PARAMETER_TAG_FILTER = Integer.valueOf(0);
    public static int PARAMETER_HIDE_PC = Integer.valueOf(0);
    public static int PARAMETER_TAG_EMBEDEDDATA = Integer.valueOf(0);

    public static UHFService getInstance() {
        throw new RuntimeException("Stub!");
    }

    public static UHFService getInstance(Context context) {
        throw new RuntimeException("Stub!");
    }

    public boolean open() {
        throw new RuntimeException("Stub!");
    }

    public void close() {
        throw new RuntimeException("Stub!");
    }

    public void registerReadTags(IReadTagsListener listener) {
        throw new RuntimeException("Stub!");
    }

    public void unregisterReadTags(IReadTagsListener listener) {
        throw new RuntimeException("Stub!");
    }

    public String getRegion() {
        throw new RuntimeException("Stub!");
    }

    public boolean setPower(int power) {
        throw new RuntimeException("Stub!");
    }

    public int getPower() {
        throw new RuntimeException("Stub!");
    }

    public boolean setParameters(int parameter, int value) {
        throw new RuntimeException("Stub!");
    }

    public boolean setParamBytes(int parameter, byte[] value) {
        throw new RuntimeException("Stub!");
    }

    public String getFirmwareVersion() {
        throw new RuntimeException("Stub!");
    }

    public boolean inventoryStart() {
        throw new RuntimeException("Stub!");
    }

    public boolean inventoryStop() {
        throw new RuntimeException("Stub!");
    }

    public boolean inventoryOnce(EPC tag, int timeoutMillis) {
        throw new RuntimeException("Stub!");
    }

    public List<EPC> getTagIDs() {
        throw new RuntimeException("Stub!");
    }

    public boolean readTagData(
        byte[] selector,
        byte[] password,
        int bank,
        int offsetBytes,
        int lengthBytes,
        byte[] output
    ) {
        throw new RuntimeException("Stub!");
    }
}
