import React, { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { 
    Container, Typography, Box, Tabs, Tab, Table, TableBody, 
    TableCell, TableContainer, TableHead, TableRow, Paper, Button, 
    TextField, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, Alert
} from '@mui/material';
import { useAuth } from '../context/AuthContext';

export default function AdminDashboardPage() {
    // 1. Ambil data user global langsung dari useAuth lu
    const { user, loading: authLoading } = useAuth();
    
    const [tabValue, setTabValue] = useState(0);
    const [bookings, setBookings] = useState([]);
    const [rooms, setRooms] = useState([]);
    
    const [currentRole, setCurrentRole] = useState(''); 
    const [loadingRole, setLoadingRole] = useState(true);
    const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });

    // State Form Ruangan
    const [openRoomDialog, setOpenRoomDialog] = useState(false);
    const [editingRoom, setEditingRoom] = useState(null);
    const [roomForm, setRoomForm] = useState({
        name: '',
        capacity: '',
        facilities: '', 
        image_url: ''
    });
    const [imageFile, setImageFile] = useState(null);

    // 2. useEffect untuk sinkronisasi role dari useAuth ke local state dashboard
    useEffect(() => {
        // Jika useAuth masih loading bawaan, tunggu dulu
        if (authLoading) return;

        if (user) {
            // Cek apakah di context lu role disimpan di user.role atau user.user_metadata.role
            const roleDariContext = user.role || user.user_metadata?.role;
            
            if (roleDariContext) {
                setCurrentRole(roleDariContext.toLowerCase());
            } else {
                // Cadangan pintar jika field role kosong di tabel users, deteksi lewat email
                const userEmail = user.email ? user.email.toLowerCase() : '';
                if (userEmail.includes('bsp')) {
                    setCurrentRole('bsp');
                } else {
                    setCurrentRole('sekre');
                }
            }
        } else {
            setCurrentRole('');
        }
        setLoadingRole(false);
    }, [user, authLoading]);

    // 3. Ambil data dashboard jika loading role sudah kelar
    useEffect(() => {
        if (!loadingRole) {
            fetchAdminData();
        }
    }, [tabValue, loadingRole]);

    const fetchAdminData = async () => {
        try {
            if (tabValue === 0) {
                const { data: bookingsData, error: bError } = await supabase
                    .from('bookings')
                    .select('*')
                    .order('created_at', { ascending: false });
                if (bError) throw bError;

                const { data: roomsData, error: rError } = await supabase
                    .from('rooms')
                    .select('id, name');
                if (rError) throw rError;

                const combinedData = (bookingsData || []).map(b => {
                    const room = (roomsData || []).find(r => r.id === b.room_id);
                    return {
                        ...b,
                        room_name: room ? room.name : `Room ID: ${b.room_id}`
                    };
                });

                setBookings(combinedData);
            } else {
                const { data, error } = await supabase
                    .from('rooms')
                    .select('*');
                if (error) throw error;
                setRooms(data || []);
            }
        } catch (err) {
            console.error('Gagal mengambil data:', err);
            showSnackbar('Gagal memuat data: ' + err.message, 'error');
        }
    };

    // TAHAP 1: Sekre Approve Booking + Auto Notif
    const handleApproveSekre = async (bookingId, userIdPeminjam) => {
        try {
            const { error: updateError } = await supabase
                .from('bookings')
                .update({ 
                    status: 'pending_bsp', 
                    approved_by_sekre: 1,      
                    approved_at_sekre: new Date().toISOString()
                })
                .eq('id', bookingId);

            if (updateError) throw updateError;

            await supabase.from('notifications').insert([{
                user_id: userIdPeminjam || null, 
                title: 'Booking Disetujui Sekretaris',
                message: 'Pengajuan booking Anda telah disetujui oleh Sekre dan sekarang menunggu verifikasi akhir dari BSP.',
                type: 'info',
                is_read: false,
                created_at: new Date().toISOString()
            }]);

            showSnackbar('Tahap 1 Berhasil: Disetujui oleh Sekre & Notifikasi Terkirim!', 'success');
            fetchAdminData();
        } catch (err) {
            showSnackbar('Gagal: ' + err.message, 'error');
        }
    };

    // TAHAP 2: BSP Approve Booking (Final) + Auto Notif
    const handleApproveBSP = async (bookingId, userIdPeminjam) => {
        try {
            const { error: updateError } = await supabase
                .from('bookings')
                .update({ 
                    status: 'approved', 
                    approved_by_bsp: 2,     
                    approved_at_bsp: new Date().toISOString()
                })
                .eq('id', bookingId);

            if (updateError) throw updateError;

            await supabase.from('notifications').insert([{
                user_id: userIdPeminjam || null,
                title: 'Booking Disetujui (Final)',
                message: 'Selamat! Pengajuan ruangan Anda resmi disetujui oleh BSP. Silakan gunakan ruangan sesuai jadwal.',
                type: 'success',
                is_read: false,
                created_at: new Date().toISOString()
            }]);

            showSnackbar('Tahap 2 Selesai: Booking Resmi Disetujui (Final)!', 'success');
            fetchAdminData();
        } catch (err) {
            showSnackbar('Gagal memproses persetujuan BSP: ' + err.message, 'error');
        }
    };

// AKSI REJECT / TOLAK BOOKING + Auto Notif (Sudah Sinkron Database)
    const handleRejectBooking = async (bookingId, userIdPeminjam) => {
        const reason = prompt('Masukkan alasan penolakan booking:');
        if (reason === null) return; // Batal jika menekan tombol cancel di prompt

        try {
            const updateFields = {};
            
            // Cek siapa yang sedang login untuk menentukan status enum database
            if (currentRole === 'sekre') {
                updateFields.status = 'rejected_sekre'; // 
                updateFields.rejected_by_sekre_reason = reason || 'Ditolak oleh Sekretaris';
            } else {
                updateFields.status = 'rejected_bsp';   // 
                updateFields.rejected_by_bsp_reason = reason || 'Ditolak oleh BSP';
            }

            const { error: updateError } = await supabase
                .from('bookings')
                .update(updateFields)
                .eq('id', bookingId);

            if (updateError) throw updateError;

            // Kirim notifikasi penolakan ke peminjam
            await supabase.from('notifications').insert([{
                user_id: userIdPeminjam || null,
                title: 'Booking Ditolak',
                message: `Maaf, pengajuan booking Anda ditolak dengan alasan: ${reason || 'Tidak ada alasan spesifik'}.`,
                type: 'error',
                is_read: false,
                created_at: new Date().toISOString()
            }]);

            showSnackbar('Booking berhasil ditolak dan status diperbarui.', 'error');
            fetchAdminData();
        } catch (err) {
            console.error(err);
            showSnackbar('Gagal menolak booking: ' + err.message, 'error');
        }
    };

    // Fungsi pembantu untuk mengunggah gambar ke Supabase Storage Bucket
    const uploadRoomImage = async (file) => {
        try {
            // Buat nama file unik agar tidak bertabrakan (misal: 1718873621_namafile.jpg)
            const fileExt = file.name.split('.').pop();
            const fileName = `${Date.now()}_room.${fileExt}`;
            const filePath = `${fileName}`;

            // 1. Upload file asli ke bucket 'room-images' yang kita buat tadi
            const { error: uploadError } = await supabase.storage
                .from('room-images')
                .upload(filePath, file);

            if (uploadError) throw uploadError;

            // 2. Ambil Public URL dari file yang barusan sukses terupload
            const { data } = supabase.storage
                .from('room-images')
                .getPublicUrl(filePath);

            return data.publicUrl; // Mengembalikan string URL publik gambar
        } catch (error) {
            console.error('Gagal upload ke Storage:', error);
            throw new Error('Gagal mengunggah gambar: ' + error.message);
        }
    };

    // KELOLA RUANGAN (Hanya untuk Sekre)
// KELOLA RUANGAN (FIX: Mendukung Upload File Gambar Langsung)
    const handleSaveRoom = async () => {
        try {
            if (!roomForm.name || !roomForm.capacity) {
                showSnackbar('Nama ruangan dan kapasitas wajib diisi!', 'error');
                return;
            }

            let finalImageUrl = roomForm.image_url;

            // 🔥 Jika Sekretaris memilih file gambar baru dari laptopnya
            if (imageFile) {
                showSnackbar('Sedang mengunggah gambar...', 'info');
                finalImageUrl = await uploadRoomImage(imageFile);
            }

            const payload = {
                name: roomForm.name,
                capacity: parseInt(roomForm.capacity),
                facilities: roomForm.facilities || null,
                image_url: finalImageUrl // 👈 Menggunakan URL dari file hasil upload tadi
            };

            if (editingRoom) {
                const { error } = await supabase
                    .from('rooms')
                    .update(payload)
                    .eq('id', editingRoom.id);
                if (error) throw error;
                showSnackbar('Data ruangan berhasil diperbarui!', 'success');
            } else {
                const { error } = await supabase
                    .from('rooms')
                    .insert([payload]);
                if (error) throw error;
                showSnackbar('Ruangan baru berhasil ditambahkan!', 'success');
            }

            setOpenRoomDialog(false);
            setEditingRoom(null);
            clearRoomForm();
            fetchAdminData();
        } catch (err) {
            showSnackbar(err.message, 'error');
        }
    };

    const handleDeleteRoom = async (roomId) => {
        if (!window.confirm('Apakah Anda yakin ingin menghapus ruangan ini?')) return;
        try {
            const { error } = await supabase
                .from('rooms')
                .delete()
                .eq('id', roomId);
            if (error) throw error;
            showSnackbar('Ruangan berhasil dihapus!', 'success');
            fetchAdminData();
        } catch (err) {
            showSnackbar('Gagal menghapus ruangan: ' + err.message, 'error');
        }
    };

    const openEditRoom = (room) => {
        setEditingRoom(room);
        setRoomForm({
            name: room.name,
            capacity: room.capacity,
            facilities: room.facilities || '',
            image_url: room.image_url || ''
        });
        setOpenRoomDialog(true);
    };

    const clearRoomForm = () => {
        setRoomForm({ name: '', capacity: '', facilities: '', image_url: '' });
        setImageFile(null);
    };

    const showSnackbar = (message, severity) => {
        setSnackbar({ open: true, message, severity });
    };

    // Tampilan Loading sewaktu mencocokkan AuthContext
    if (loadingRole || authLoading) {
        return (
            <Container maxWidth="lg" sx={{ mt: 4, textAlign: 'center' }}>
                <Typography>Memeriksa Hak Akses Pengguna...</Typography>
            </Container>
        );
    }

    return (
        <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h4" component="h1" fontWeight="bold" color="primary">
                    Dashboard Admin SRF
                </Typography>
                <Typography variant="body2" color="textSecondary" sx={{ bgcolor: '#eee', px: 2, py: 0.5, borderRadius: 2 }}>
                    Role: <b>{currentRole === 'sekre' ? 'Sekretaris' : currentRole === 'bsp' ? 'BSP' : 'Tanpa Hak Akses'}</b>
                </Typography>
            </Box>

            <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
                <Tabs value={tabValue} onChange={(e, newValue) => setTabValue(newValue)}>
                    <Tab label="Verifikasi Booking" />
                    <Tab label="Kelola Ruangan" />
                </Tabs>
            </Box>

            {/* TAB 1: VERIFIKASI BOOKING */}
            {tabValue === 0 && (
                <TableContainer component={Paper} elevation={3}>
                    <Table>
                        <TableHead sx={{ backgroundColor: '#f5f5f5' }}>
                            <TableRow>
                                <TableCell><b>Nama Peminjam</b></TableCell>
                                <TableCell><b>Ruangan</b></TableCell>
                                <TableCell><b>Tanggal & Waktu</b></TableCell>
                                <TableCell><b>Keperluan</b></TableCell>
                                <TableCell><b>Status</b></TableCell>
                                <TableCell align="center"><b>Aksi Verifikasi</b></TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {bookings.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} align="center">Tidak ada pengajuan booking.</TableCell>
                                </TableRow>
                            ) : (
                                bookings.map((b) => (
                                    <TableRow key={b.id}>
                                        <TableCell>{b.attendee_name || 'Tidak ada nama'}</TableCell>
                                        <TableCell>{b.room_name}</TableCell>
                                        <TableCell>{b.booking_date}<br/><Typography variant="caption" color="textSecondary">{b.start_time} - {b.end_time}</Typography></TableCell>
                                        <TableCell>{b.purpose || '-'}</TableCell>
                                        <TableCell><b>{b.status}</b></TableCell>
                                        <TableCell align="center">
                                            
                                         {/* KONDISI 1: Sekre Approve (Mendukung status pending & pending_sekre bawaan) */}
                                            {(b.status === 'pending' || b.status === 'pending_sekre') && currentRole === 'sekre' && (
                                                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center' }}>
                                                    <Button variant="contained" color="success" size="small" onClick={() => handleApproveSekre(b.id, b.user_id)}>Setuju (Sekre)</Button>
                                                    <Button variant="contained" color="error" size="small" onClick={() => handleRejectBooking(b.id, b.user_id)}>Tolak</Button>
                                                </Box>
                                            )}

                                            {/* KONDISI 2: BSP Approve (FIX: Diubah mencari status 'pending_bsp') */}
                                            {b.status === 'pending_bsp' && currentRole === 'bsp' && (
                                                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center' }}>
                                                    <Button variant="contained" color="primary" size="small" onClick={() => handleApproveBSP(b.id, b.user_id)}>Setuju Final (BSP)</Button>
                                                    <Button variant="contained" color="error" size="small" onClick={() => handleRejectBooking(b.id, b.user_id)}>Tolak</Button>
                                                </Box>
                                            )}

                                            {/* INFO TEKS ALUR STATUS */}
                                            {(b.status === 'pending' || b.status === 'pending_sekre') && currentRole === 'bsp' && (
                                                <Typography variant="body2" color="textSecondary">Menunggu Persetujuan Sekre</Typography>
                                            )}
                                            {/* FIX: Diubah ke pending_bsp */}
                                            {b.status === 'pending_bsp' && currentRole === 'sekre' && (
                                                <Typography variant="body2" color="success.main">Menunggu Persetujuan BSP</Typography>
                                            )}
                                            {b.status === 'approved' && (
                                                <Typography variant="body2" color="green" fontWeight="bold">Selesai (Approved Final)</Typography>
                                            )}
                                            {/* FIX: Mendukung string rejected_sekre & rejected_bsp */}
                                            {(b.status === 'rejected_sekre' || b.status === 'rejected_bsp') && (
                                                <Typography variant="body2" color="error.main">Booking Ditolak</Typography>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}

            {/* TAB 2: KELOLA RUANGAN */}
            {tabValue === 1 && (
                <Box>
                    {currentRole === 'sekre' && (
                        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
                            <Button variant="contained" color="primary" onClick={() => { setEditingRoom(null); clearRoomForm(); setOpenRoomDialog(true); }}>
                                + Tambah Ruangan Baru
                            </Button>
                        </Box>
                    )}

                    <TableContainer component={Paper} elevation={3}>
                        <Table>
                            <TableHead sx={{ backgroundColor: '#f5f5f5' }}>
                                <TableRow>
                                    <TableCell><b>Nama Ruangan</b></TableCell>
                                    <TableCell><b>Kapasitas</b></TableCell>
                                    <TableCell><b>Fasilitas</b></TableCell>
                                    {currentRole === 'sekre' && <TableCell align="center"><b>Aksi Kelola</b></TableCell>}
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {rooms.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={currentRole === 'sekre' ? 4 : 3} align="center">Belum ada data ruangan.</TableCell>
                                    </TableRow>
                                ) : (
                                    rooms.map((room) => (
                                        <TableRow key={room.id}>
                                            <TableCell>{room.name}</TableCell>
                                            <TableCell>{room.capacity} Orang</TableCell>
                                            <TableCell>{room.facilities || '-'}</TableCell>
                                            
                                            {currentRole === 'sekre' && (
                                                <TableCell align="center">
                                                    <Button variant="outlined" color="primary" size="small" sx={{ mr: 1 }} onClick={() => openEditRoom(room)}>Edit</Button>
                                                    <Button variant="outlined" color="error" size="small" onClick={() => handleDeleteRoom(room.id)}>Hapus</Button>
                                                </TableCell>
                                            )}
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </Box>
            )}

            {/* DIALOG FORM RUANGAN */}

            <Dialog open={openRoomDialog} onClose={() => setOpenRoomDialog(false)} fullWidth maxWidth="sm">
                <DialogTitle>{editingRoom ? 'Edit Data Ruangan' : 'Tambah Ruangan Baru'}</DialogTitle>
                <DialogContent>
                    <TextField 
                        margin="dense" 
                        label="Nama Ruangan" 
                        fullWidth 
                        value={roomForm.name} 
                        onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })} 
                    />
                    <TextField 
                        margin="dense" 
                        label="Kapasitas (Orang)" 
                        type="number" 
                        fullWidth 
                        value={roomForm.capacity} 
                        onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} 
                    />
                    <TextField 
                        margin="dense" 
                        label="Fasilitas" 
                        fullWidth 
                        value={roomForm.facilities} 
                        onChange={(e) => setRoomForm({ ...roomForm, facilities: e.target.value })} 
                    />
                    
                    {/* INPUT FILE CLOUD STORAGE BARU (MENGGANTIKAN TEXTFIELD URL) */}
                    <Box sx={{ mt: 3, mb: 1, p: 3, border: '2px dashed #667eea', borderRadius: 3, textAlign: 'center', bgcolor: '#f8f9fa' }}>
                        <Typography variant="body2" fontWeight={600} color="textSecondary" sx={{ mb: 1.5 }}>
                            {editingRoom ? 'Foto Ruangan Aktif Terdeteksi' : 'Pilih Foto Ruangan Baru'}
                        </Typography>
                        
                        <input
                            type="file"
                            accept="image/*"
                            id="upload-room-pic"
                            style={{ display: 'none' }} // Sembunyikan input bawaan HTML yang jelek
                            onChange={(e) => {
                                if (e.target.files && e.target.files[0]) {
                                    setImageFile(e.target.files[0]);
                                }
                            }}
                        />
                        
                        <label htmlFor="upload-room-pic">
                            <Button variant="outlined" component="span" color="primary" sx={{ textTransform: 'none', borderRadius: 20 }}>
                                {imageFile ? 'Ganti File Gambar' : 'Pilih File Gambar (.png/.jpg)'}
                            </Button>
                        </label>

                        {imageFile ? (
                            <Typography variant="body2" color="success.main" fontWeight={600} sx={{ display: 'block', mt: 2 }}>
                                📄 Siap Upload: {imageFile.name}
                            </Typography>
                        ) : editingRoom?.image_url ? (
                            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 2, wordBreak: 'break-all' }}>
                                Link saat ini: {editingRoom.image_url}
                            </Typography>
                        ) : null}
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 2, pr: 3 }}>
                    <Button onClick={() => setOpenRoomDialog(false)} sx={{ textTransform: 'none' }}>Batal</Button>
                    <Button onClick={handleSaveRoom} variant="contained" color="primary" sx={{ textTransform: 'none', borderRadius: 20, px: 3 }}>
                        Simpan
                    </Button>
                </DialogActions>
            </Dialog>

            <Snackbar open={snackbar.open} autoHideDuration={4000} onClose={() => setSnackbar({ ...snackbar, open: false })}>
                <Alert severity={snackbar.severity} sx={{ width: '100%' }}>{snackbar.message}</Alert>
            </Snackbar>
        </Container>
    );
}